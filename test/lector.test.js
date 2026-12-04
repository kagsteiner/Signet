const test = require('node:test');
const assert = require('node:assert/strict');

const { createLector } = require('../server/lector');
const { createTempDb } = require('../test-support/temp-db');
const { startTestServer, createAuthState } = require('../test-support/server');

const given = 'Mara gave the only brass key to Jorin.';
const used = 'Mara opened the gate with the brass key.';
const manuscript = 'Departure\n' + given + '\n\n---\nThe gate\n' + used;

function usageLog() {
  const calls = [];
  let finish;
  const total = new Promise((resolve) => { finish = resolve; });
  return {
    calls, total,
    log(line) {
      const entry = JSON.parse(line.slice(line.indexOf('{')));
      if (line.startsWith('[LECTOR TOTAL]')) finish(entry);
      else calls.push(entry);
    },
  };
}

function mockModel() {
  const requests = [];
  return {
    model: 'configured-model',
    requests,
    async complete(_prompt, input, usage) {
      const data = JSON.parse(input);
      requests.push(data);
      usage('served-model', 100, 25);
      if (data.excerpt) {
        const first = data.chapter === 1;
        return JSON.stringify({
          facts: [{ fact: first ? 'Jorin has the only key' : 'Mara uses the key', quote: first ? given : used }],
          findings: [{ kind: 'language', note: 'Unsupported.', quotes: ['This is absent from the source.'] }],
        });
      }
      if (data.facts) return JSON.stringify({ findings: [
        { note: 'Mara uses the key she gave to Jorin.', factIds: [1, 2] },
        { note: 'Invalid evidence', factIds: [1, 1000] },
      ] });
      assert.match(data.candidates[0].passages[0].context, /only brass key/);
      return '{"keep":[0]}';
    },
  };
}

test('lector compares chapters, grounds findings, logs actual usage, and remembers intentional passages', async (t) => {
  const fixture = createTempDb();
  t.after(() => fixture.cleanup());
  const user = fixture.db.createUser('Author');
  const story = fixture.db.createStory(user.id);
  const input = { manuscript, mode: 'continuity', intent: 'There is only one key.', outline: false };

  const usage = usageLog();
  const model = mockModel();
  const lector = createLector(fixture.db, usage.log);
  const { run } = lector.start(story.id, input, model);
  assert.equal(lector.start(story.id, input, model).status, 409);
  const total = await usage.total;
  assert.equal(total.status, 'completed');
  assert.equal(total.runId, run.id);
  assert.equal(usage.calls.length, 4);
  assert.deepEqual(total.models, [
    { model: 'served-model', inputTokens: 400, outputTokens: 100, unknownInput: 0, unknownOutput: 0 },
  ]);
  assert.equal(model.requests[0].storyIntent, input.intent);

  const reopened = createLector(fixture.db);
  const completed = reopened.current(story.id);
  assert.equal(completed.findings.length, 1);
  const finding = completed.findings[0];
  assert.deepEqual(finding.evidence.map((place) => place.quote), [used, given]);
  assert.equal(finding.evidence[0].start, manuscript.indexOf(used));
  assert.equal(reopened.dismiss(story.id, completed.id, finding.key), true);

  const rerunLog = usageLog();
  const rerun = createLector(fixture.db, rerunLog.log);
  rerun.start(story.id, input, mockModel());
  await rerunLog.total;
  assert.deepEqual(rerun.current(story.id).findings, []);
});

test('lector cancellation stops further calls and records the last in-flight usage', async (t) => {
  const fixture = createTempDb();
  t.after(() => fixture.cleanup());
  const story = fixture.db.createStory(fixture.db.createUser('Author').id);
  const usage = usageLog();
  const lector = createLector(fixture.db, usage.log);
  let entered;
  const started = new Promise((resolve) => { entered = resolve; });
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const model = {
    model: 'test-model',
    async complete(_prompt, _input, report) {
      entered();
      await pending;
      report('test-model', 20, 5);
      return '{"facts":[],"findings":[]}';
    },
  };

  const { run } = lector.start(story.id, { manuscript, mode: 'language', intent: '' }, model);
  await started;
  assert.equal(lector.cancel(story.id, run.id).status, 'cancelled');
  release();
  const total = await usage.total;
  assert.equal(total.status, 'cancelled');
  assert.equal(usage.calls.length, 1);
  assert.equal(total.models[0].inputTokens, 20);
  assert.equal(lector.current(story.id).status, 'cancelled');
});

test('invalid model output is retried and missing usage is counted separately', async (t) => {
  const fixture = createTempDb();
  t.after(() => fixture.cleanup());
  const story = fixture.db.createStory(fixture.db.createUser('Author').id);
  const usage = usageLog();
  const lector = createLector(fixture.db, usage.log);
  const model = {
    model: 'test-model',
    async complete() { return 'malformed'; },
  };
  lector.start(story.id, { manuscript, mode: 'language', intent: '' }, model);
  const total = await usage.total;
  assert.equal(total.status, 'failed');
  assert.equal(usage.calls.length, 2);
  assert.equal(usage.calls[0].inputTokens, null);
  assert.equal(total.models[0].unknownInput, 2);
  assert.equal(total.models[0].unknownOutput, 2);
});

test('lector API uses a draft snapshot, resolves linked intent, and requires story ownership', async (t) => {
  const fixture = createTempDb();
  const usage = usageLog();
  const model = mockModel();
  const server = await startTestServer({ db: fixture.db, ai: { getLectorModel: () => model }, logLector: usage.log });
  t.after(async () => { await server.close(); fixture.cleanup(); });

  const author = createAuthState(fixture.db);
  const other = createAuthState(fixture.db);
  const story = fixture.db.createStory(author.user.id, { initialContent: 'Previously saved text.' });
  const plan = fixture.db.createStory(author.user.id, { initialContent: 'Linked intent.' });
  fixture.db.updateStory(story.id, author.user.id, { intent_story_id: plan.id });
  const path = server.origin + '/api/stories/' + story.id + '/lector';

  assert.equal((await fetch(path)).status, 401);
  assert.equal((await fetch(path, { headers: { Cookie: other.cookie } })).status, 404);
  const response = await fetch(path, {
    method: 'POST',
    headers: { Cookie: author.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ manuscript, mode: 'continuity', storyIntent: 'Unused inline draft.' }),
  });
  assert.equal(response.status, 202);
  const { run } = await response.json();
  await usage.total;
  assert.equal(model.requests[0].storyIntent, 'Linked intent.');
  assert.match(model.requests[0].excerpt, /Mara gave/);

  const cancel = await fetch(path + '/' + run.id + '/cancel', { method: 'POST', headers: { Cookie: other.cookie } });
  assert.equal(cancel.status, 404);
  const result = await fetch(path, { headers: { Cookie: author.cookie } });
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal((await result.json()).run.findings.length, 1);
  assert.equal(fixture.db.getStory(story.id, author.user.id).content_markdown, 'Previously saved text.');
});

test('language findings need the optional style pass and exact manuscript evidence', async (t) => {
  const fixture = createTempDb();
  t.after(() => fixture.cleanup());
  const story = fixture.db.createStory(fixture.db.createUser('Author').id);
  const passage = 'The silence weighed. Still, the silence weighed.';
  const model = {
    model: 'test-model',
    async complete() {
      return JSON.stringify({ facts: [], findings: [
        { kind: 'language', note: 'The image occurs twice in one paragraph.', quotes: [passage] },
        { kind: 'language', note: 'Unsupported.', quotes: ['Fabricated passage.'] },
      ] });
    },
  };

  for (const mode of ['continuity', 'language']) {
    const usage = usageLog();
    const lector = createLector(fixture.db, usage.log);
    lector.start(story.id, { manuscript: passage, mode, intent: '' }, model);
    await usage.total;
    assert.equal(lector.current(story.id).findings.length, mode === 'language' ? 1 : 0);
  }
});

test('review dialogue is scoped, reconsidered against the current draft and persisted with the finding', async (t) => {
  const fixture = createTempDb();
  const usage = usageLog();
  const baseModel = mockModel();
  const bridge = 'Jorin slid the brass key back to Mara through the window.';
  const replyInputs = [];
  const server = await startTestServer({
    db: fixture.db,
    logLector: usage.log,
    ai: { getLectorModel: () => ({
      ...baseModel,
      async complete(prompt, input, report) {
        const data = JSON.parse(input);
        if (!data.authorMessage) return baseModel.complete(prompt, input, report);
        replyInputs.push(data);
        report('served-model', 150, 25);
        if (data.authorMessage === 'Find a fake quote') {
          return JSON.stringify({ reply: 'This is invented.', verdict: 'revised', quote: 'An invented quote.' });
        }
        return JSON.stringify({
          reply: 'I missed the return at the window. I withdraw the finding.',
          verdict: 'withdrawn', quote: bridge,
        });
      },
    }) },
  });
  t.after(async () => { await server.close(); fixture.cleanup(); });
  const author = createAuthState(fixture.db);
  const other = createAuthState(fixture.db);
  const story = fixture.db.createStory(author.user.id, { initialContent: manuscript });
  const path = server.origin + '/api/stories/' + story.id + '/lector';
  const fetchAs = (url, body, account = author) => fetch(url, {
    headers: { Cookie: account.cookie, 'Content-Type': 'application/json' },
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
  });

  // Appending context far enough from the evidence preserves the original anchors.
  const source = manuscript.replace('\n\n---', '\n' + 'Existing context. '.repeat(12) + '\n\n---\n' + 'Lead-in. '.repeat(12));
  const amended = source.replace('\n\n---', '\n\n' + bridge + '\n\n---');
  await fetchAs(path, { manuscript: source, mode: 'continuity' });
  await usage.total;
  const { run } = await (await fetchAs(path)).json();
  const { key } = run.findings[0];
  const threadPath = path + '/' + run.id + '/findings/' + key + '/dialogue';
  assert.equal((await fetchAs(threadPath, null, other)).status, 404);
  assert.equal((await fetchAs(threadPath, { manuscript: amended, message: 'Please reconsider' }, other)).status, 404);
  assert.deepEqual((await (await fetchAs(threadPath)).json()).thread.turns, []);
  assert.equal((await fetchAs(threadPath, { manuscript: source.replace(given, 'Changed passage.'), message: 'Please reconsider' })).status, 409);

  const first = await fetchAs(threadPath, { manuscript: amended, message: 'He gives it back at the window.' });
  assert.equal(first.status, 200);
  const { thread } = await first.json();
  assert.equal(thread.verdict, 'withdrawn');
  assert.equal(thread.turns[0].quote, bridge);
  assert.match(replyInputs[0].manuscript.passages[0], /slid the brass key back/);
  assert.deepEqual((await (await fetchAs(threadPath)).json()).thread, thread);
  assert.equal((await (await fetchAs(path)).json()).run.findings[0].verdict, 'withdrawn');

  assert.equal((await fetchAs(threadPath, { manuscript: amended, message: 'Find a fake quote' })).status, 502);
  assert.deepEqual((await (await fetchAs(threadPath)).json()).thread.turns, thread.turns);
  assert.equal(replyInputs[1].previousVerdict, 'withdrawn');
  assert.equal(replyInputs[1].conversation[0].author, 'He gives it back at the window.');
  assert.equal(fixture.db.getStory(story.id, author.user.id).content_markdown, manuscript);

  assert.equal((await fetchAs(path + '/' + run.id + '/dismiss', { key })).status, 200);
  assert.equal((await fetchAs(threadPath)).status, 404);
});
