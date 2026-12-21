import type { AboutContent } from './About'

export const ABOUT: AboutContent = {
  app: 'EDS',
  tagline: 'Event Data Service',
  intro:
    'EDS reads card swipe events from Kafka and validates each one: does the card exist, is it active and not expired, is the amount valid and under the card’s limit. It saves every outcome (approved, or rejected with a reason) and publishes the approved swipes for the apps downstream. To use it, your app writes swipes to one topic, or reads the approved ones through ERS.',
  diagramTitle: 'How swipes flow through EDS',
  nodes: [
    { id: 'producer', col: 0, row: 1, title: 'Your producer', sub: 'card terminal / gateway', tone: 'violet' },
    { id: 'kafka', col: 1, row: 1, title: 'Kafka', sub: 'card-swipes(-approved)', tone: 'sky' },
    { id: 'eds', col: 2, row: 1, title: 'EDS', sub: 'validates swipes', tone: 'accent' },
    { id: 'ers', col: 2, row: 0, title: 'ERS', sub: 'may EDS publish?', tone: 'warn' },
    { id: 'db', col: 2, row: 2, title: 'PostgreSQL', sub: 'swipes, cards (PGaas)', tone: 'muted' },
    { id: 'consumer', col: 1, row: 2, title: 'Your consumer', sub: 'registered in ERS', tone: 'ok' },
  ],
  steps: [
    { from: 'producer', to: 'kafka', label: 'writes a swipe', detail: 'topic card-swipes, key = card' },
    { from: 'kafka', to: 'eds', lane: -1, label: 'reads in group eds', detail: 'one record = one transaction' },
    { from: 'eds', to: 'db', label: 'saves the outcome', detail: 'approved / rejected + reason' },
    { from: 'eds', to: 'ers', label: 'may I still publish?', detail: 'every minute, not per event' },
    { from: 'eds', to: 'kafka', lane: 1, label: 'publishes approved', detail: 'card-swipes-approved, ers-*' },
    { from: 'kafka', to: 'consumer', label: 'you read approved swipes', detail: 'with your ERS registration' },
  ],
  stepsTitle: 'Connect your app in four steps',
  cards: [
    {
      title: 'Write swipes to card-swipes',
      body: 'One JSON event per Kafka record. `expiry`, `merchantCategory`, `terminalId` and `timestamp` are optional.',
      code: '{\n  "eventId": "7f0c2a6e-3c1b-4a55-9d1e-2b8f0f6a9c11",\n  "cardNumber": "4111111111111111",\n  "expiry": "08/29",\n  "amount": 1250.00,\n  "currency": "INR",\n  "merchant": "Corner Grocery",\n  "merchantCategory": "5411",\n  "terminalId": "T-1001",\n  "timestamp": "2026-12-12T10:15:00Z"\n}',
    },
    {
      title: 'Key each record by the card',
      body: 'Use a hash of the card number as the Kafka key, so one card’s swipes stay on one partition, in order. Reuse an `eventId` only for the same swipe: a new record with an old `eventId` is a `DUPLICATE_EVENT`.',
    },
    {
      title: 'Read the outcome',
      body: 'Every swipe is in Swipes with its outcome and reason; the dashboard shows rejection reasons by count. Rejections: `MALFORMED_EVENT`, `UNKNOWN_CARD`, `CARD_BLOCKED`, `CARD_EXPIRED`, `LIMIT_EXCEEDED`…',
    },
    {
      title: 'Consume approved swipes',
      body: 'Approved swipes go to `card-swipes-approved` as `card-swipe-approved` v1. Register in ERS as a consumer of that event; it names your group and the fields you may keep.',
      code: '{"swipeId": "8812", "eventId": "7f0c2a6e-…", "cardLast4": "1111", "amount": 1250,\n "currency": "INR", "merchant": "Corner Grocery", "merchantCategory": "5411",\n "terminalId": "T-1001", "swipedAt": "…", "approvedAt": "…"}',
      note: 'No full card number ever leaves EDS.',
    },
  ],
  codeTitle: 'Send a test swipe',
  stacks: [
    {
      name: 'KafkaJS',
      hint: 'From a Node.js producer:',
      code: "import { createHash } from 'node:crypto'\n\nconst key = createHash('sha256').update(swipe.cardNumber).digest('hex')\nawait producer.send({ topic: 'card-swipes',\n  messages: [{ key, value: JSON.stringify(swipe), headers: { producer: 'pos-gateway' } }] })",
    },
    {
      name: 'kcat',
      hint: 'One swipe from the shell (local Kafka):',
      code: "echo 'k1:{\"eventId\":\"e-1\",\"cardNumber\":\"4111111111111111\",\"amount\":99.5,\"currency\":\"INR\",\"merchant\":\"Cafe Mocha\"}' \\\n  | kcat -P -b localhost:19092 -t card-swipes -K:",
    },
    {
      name: 'Hawkeye',
      hint: 'No code at all: Hawkeye → Live flow → Generate Events, preset Card swipe (EDS), a steady stream at N/s with a share built to be rejected.',
      code: 'preset: Card swipe (EDS)\nrate:   20/s\nreject: 15 %',
    },
  ],
  talks: [
    ['Your producer → Kafka', 'card-swipe JSON on `card-swipes`', 'per swipe', 'your Kafka credentials; key = card hash'],
    ['EDS → Kafka', 'reads in group `eds`; publishes to `card-swipes-approved`', 'continuously', 'offsets committed after the database transaction'],
    ['EDS → PostgreSQL', 'one swipe row per record; cards by SHA-256', 'per record', 'its own database from PGaas; card numbers never stored'],
    ['EDS → ERS', '`GET /api/v1/registration`', 'every minute', 'Bearer ERS key; publishing stops when revoked'],
    ['Your consumer → Kafka', 'reads approved swipes in the group ERS names', 'continuously', 'your ERS registration (Kafka direct)'],
  ],
  foot: 'Nothing approved is lost: the swipe table is the outbox, and a swipe is marked published only after Kafka acknowledged it. Rules: `docs/validation.md`.',
}
