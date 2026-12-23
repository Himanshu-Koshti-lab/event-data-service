package dev.eds;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.annotation.Configuration;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What deploy/components/vault-agent relies on: files written by vault-agent become EDS settings. */
class VaultSecretFilesTest {

	@Configuration
	static class Empty {
	}

	private static String setting(Path dir, String name) {
		try (var context = new SpringApplicationBuilder(Empty.class).web(WebApplicationType.NONE)
				.run("--spring.config.import=configtree:" + dir + "/")) {
			return context.getEnvironment().getProperty(name);
		}
	}

	@Test
	void filesFromVaultAgentSetTheErsKeyAndHeimdallSecret(@TempDir Path dir) throws Exception {
		Files.writeString(dir.resolve("EDS_ERS_KEY"), "ers_dummy");
		Files.writeString(dir.resolve("EDS_HEIMDALL_CLIENT_SECRET"), "dummy \"quoted\" value");
		assertThat(setting(dir, "eds.publish.ers-key")).isEqualTo("ers_dummy");
		assertThat(setting(dir, "eds.heimdall.client-secret")).isEqualTo("dummy \"quoted\" value");
	}

	@Test
	void aMissingDirectoryStopsTheStart(@TempDir Path dir) {
		assertThatThrownBy(() -> setting(dir.resolve("nope"), "eds.publish.ers-key")).hasMessageContaining("nope");
	}
}
