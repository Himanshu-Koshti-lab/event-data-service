package dev.eds;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.kafka.KafkaContainer;
import org.testcontainers.postgresql.PostgreSQLContainer;

import com.sun.net.httpserver.HttpServer;

import dev.eds.card.TestCards;
import dev.eds.kafka.DatabaseOutage;
import dev.eds.publish.ApprovedPublisher;
import dev.eds.publish.ErsRegistration;
import dev.eds.swipe.SwipeRepository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The EDS end of the chain card-swipes → EDS → card-swipes-approved, against a real Kafka and PostgreSQL and a fake ERS
 * that grants (or refuses) EDS's DIRECT producer registration.
 */
@SpringBootTest
@Testcontainers
class ApprovedChainIntegrationTest {

	static final String TOPIC = "card-swipes-approved";

	@Container
	static final KafkaContainer KAFKA = new KafkaContainer("apache/kafka:4.2.0");

	@Container
	static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17-alpine");

	/** 200 with the grant, or 401 once the registration is "revoked". */
	static final AtomicInteger ERS_STATUS = new AtomicInteger(200);
	static final HttpServer ERS = fakeErs();

	static HttpServer fakeErs() {
		try {
			var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
			server.createContext("/api/v1/registration", ex -> {
				byte[] body = ERS_STATUS.get() != 200 ? "{}".getBytes(StandardCharsets.UTF_8) : """
						{"registration": 7, "app": "eds", "event": "card-swipe-approved", "topic": "%s", "version": 1,
						 "direction": "PRODUCER", "delivery": "DIRECT", "status": "APPROVED",
						 "fields": [
						   {"name": "swipeId", "type": "STRING", "required": true},
						   {"name": "eventId", "type": "STRING", "required": true},
						   {"name": "cardLast4", "type": "STRING", "required": true},
						   {"name": "amount", "type": "NUMBER", "required": true},
						   {"name": "currency", "type": "STRING", "required": true},
						   {"name": "merchant", "type": "STRING", "required": true},
						   {"name": "swipedAt", "type": "TIMESTAMP", "required": true},
						   {"name": "approvedAt", "type": "TIMESTAMP", "required": true}],
						 "bootstrapServers": "x", "consumerGroup": null,
						 "headers": {"ers-event": "card-swipe-approved", "ers-version": "1", "ers-producer": "eds"}}"""
					.formatted(TOPIC).getBytes(StandardCharsets.UTF_8);
				boolean ok = "Bearer ers_test_key".equals(ex.getRequestHeaders().getFirst("Authorization"));
				ex.sendResponseHeaders(ok ? ERS_STATUS.get() : 401, body.length);
				ex.getResponseBody().write(body);
				ex.close();
			});
			server.start();
			return server;
		}
		catch (java.io.IOException e) {
			throw new IllegalStateException(e);
		}
	}

	@AfterAll
	static void stopErs() {
		ERS.stop(0);
	}

	@DynamicPropertySource
	static void props(DynamicPropertyRegistry r) {
		r.add("spring.kafka.bootstrap-servers", KAFKA::getBootstrapServers);
		r.add("spring.datasource.url", POSTGRES::getJdbcUrl);
		r.add("spring.datasource.username", POSTGRES::getUsername);
		r.add("spring.datasource.password", POSTGRES::getPassword);
		// Fail fast while the database is unreachable, so the test sees the waiting.
		r.add("spring.datasource.hikari.connection-timeout", () -> "2000");
		r.add("eds.topic.replication-factor", () -> "1");
		r.add("eds.auth.admin-password", () -> "admin-test-password");
		r.add("eds.publish.ers-url", () -> "http://127.0.0.1:" + ERS.getAddress().getPort());
		r.add("eds.publish.ers-key", () -> "ers_test_key");
	}

	@Autowired
	KafkaTemplate<String, String> kafka;

	@Autowired
	SwipeRepository swipes;

	@Autowired
	ErsRegistration ers;

	@Autowired
	ApprovedPublisher publisher;

	@Autowired
	DatabaseOutage outage;

	@Autowired
	JsonMapper json;

	private final List<ConsumerRecord<String, String>> received = new ArrayList<>();
	private KafkaConsumer<String, String> reader;

	private String swipe(String eventId) {
		var card = TestCards.ALL.getFirst();
		return """
				{"eventId":"%s","cardNumber":"%s","expiry":"%s","amount":125.5,"currency":"INR","merchant":"Shop"}"""
			.formatted(eventId, card.number(), card.printedExpiry());
	}

	/** Everything on card-swipes-approved so far. */
	private List<ConsumerRecord<String, String>> approvedTopic() {
		if (reader == null) {
			var p = new Properties();
			p.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
			p.put(ConsumerConfig.GROUP_ID_CONFIG, "test-" + UUID.randomUUID());
			p.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
			reader = new KafkaConsumer<>(p, new StringDeserializer(), new StringDeserializer());
			reader.subscribe(List.of(TOPIC));
		}
		reader.poll(Duration.ofMillis(500)).forEach(received::add);
		return received;
	}

	private long countWith(String eventIdPrefix) {
		return approvedTopic().stream().filter(r -> r.value().contains("\"" + eventIdPrefix)).count();
	}

	@Test
	void approvedSwipesFlowOnlyWhileErsApproves() throws Exception {
		// Approved: two good swipes go out, a broken one and a duplicate do not.
		ERS_STATUS.set(200);
		ers.check();
		kafka.send("card-swipes", "a", swipe("chain-1"));
		kafka.send("card-swipes", "a", swipe("chain-2"));
		kafka.send("card-swipes", "a", swipe("chain-2"));
		kafka.send("card-swipes", "a", "{broken");
		await().atMost(Duration.ofSeconds(30)).until(() -> countWith("chain-") == 2);
		var first = approvedTopic().stream().filter(r -> r.value().contains("chain-1")).findFirst().orElseThrow();
		JsonNode body = json.readTree(first.value());
		assertThat(body.propertyNames()).containsExactly("swipeId", "eventId", "cardLast4", "amount", "currency",
				"merchant", "swipedAt", "approvedAt");
		assertThat(body.get("amount").asDouble()).isEqualTo(125.5);
		assertThat(first.value()).doesNotContain(TestCards.ALL.getFirst().number());
		assertThat(new String(first.headers().lastHeader("ers-producer").value(), StandardCharsets.UTF_8)).isEqualTo("eds");
		assertThat(new String(first.headers().lastHeader("ers-event").value(), StandardCharsets.UTF_8))
			.isEqualTo("card-swipe-approved");
		assertThat(first.key()).isEqualTo("chain-1");

		// Revoked in ERS: the swipe is still validated and saved, but waits in the outbox.
		ERS_STATUS.set(401);
		ers.check();
		assertThat(ers.state()).isEqualTo(ErsRegistration.State.DENIED);
		kafka.send("card-swipes", "a", swipe("chain-3"));
		await().atMost(Duration.ofSeconds(20)).until(() -> publisher.status().backlog() == 1);
		Thread.sleep(1500);
		assertThat(countWith("chain-3")).isZero();

		// Approved again: the backlog goes out, once.
		ERS_STATUS.set(200);
		ers.check();
		await().atMost(Duration.ofSeconds(20)).until(() -> countWith("chain-3") == 1);
		// Marked published only after Kafka's acknowledgement, so a moment after the record is on the topic.
		await().atMost(Duration.ofSeconds(10)).until(() -> publisher.status().backlog() == 0);
		Thread.sleep(1500);
		assertThat(countWith("chain-")).isEqualTo(3);
	}

	@Test
	void aDatabaseOutageLosesNoSwipe() throws Exception {
		ERS_STATUS.set(200);
		ers.check();
		long before = swipes.count();

		// Refuse new connections and cut the open ones: the database is "down".
		POSTGRES.execInContainer("sh", "-c",
				"sed -i '1i host all all all reject' /var/lib/postgresql/data/pg_hba.conf");
		POSTGRES.execInContainer("psql", "-U", POSTGRES.getUsername(), "-d", POSTGRES.getDatabaseName(), "-c",
				"select pg_reload_conf(); select pg_terminate_backend(pid) from pg_stat_activity "
						+ "where pid <> pg_backend_pid() and backend_type = 'client backend'");
		for (int i = 1; i <= 5; i++) {
			kafka.send("card-swipes", "o", swipe("outage-" + i));
		}
		// Longer than the old 3 tries a second apart: those swipes would have been skipped.
		await().atMost(Duration.ofSeconds(20)).until(() -> outage.waitingSince() != null);
		Thread.sleep(8000);
		assertThat(outage.waitingSince()).isNotNull();

		// The database is back: every swipe is saved and published exactly once.
		POSTGRES.execInContainer("sh", "-c", "sed -i '1d' /var/lib/postgresql/data/pg_hba.conf");
		POSTGRES.execInContainer("psql", "-U", POSTGRES.getUsername(), "-d", POSTGRES.getDatabaseName(), "-c",
				"select pg_reload_conf()");
		await().atMost(Duration.ofSeconds(90)).until(() -> {
			try {
				return swipes.count() == before + 5;
			}
			catch (RuntimeException e) {
				return false;
			}
		});
		assertThat(outage.waitingSince()).isNull();
		assertThat(outage.deadLetteredCount()).isZero();
		await().atMost(Duration.ofSeconds(30)).until(() -> countWith("outage-") == 5);
		Thread.sleep(1500);
		for (int i = 1; i <= 5; i++) {
			String id = "outage-" + i;
			assertThat(approvedTopic().stream().filter(r -> r.value().contains("\"" + id + "\"")).count()).as(id).isEqualTo(1);
		}
	}
}
