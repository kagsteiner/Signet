const express = require('express');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const path = require('path');

const defaultDb = require('./db');
const chapters = require('./public/chapters');
const defaultAi = require('./ai');
const defaultPrompts = require('./prompts');
const { createLector } = require('./server/lector');
const { createLectorDialogue } = require('./server/lector-dialogue');
const {
  getBasePath,
  hasOuterMatchingQuotes,
  normalizeRewriteResult,
  buildRewriteContext,
  buildRewriteMessages,
  buildRecallContext,
  normalizeRecallResult,
} = require('./server/app-helpers');

const DEBUG_PREMIUM_CONTINUATION = false;

function renderErrorPage(message) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Signet</title>
  <style>
    body {
      font-family: 'Iowan Old Style', 'Palatino Linotype', 'Palatino', Georgia, serif;
      background: #faf6f0;
      color: #3d3229;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      margin: 0;
    }
    .msg {
      text-align: center;
      max-width: 400px;
      line-height: 1.7;
      font-size: 1.1rem;
    }
  </style>
</head>
<body><div class="msg">${message}</div></body>
</html>`;
}

function createApp(options = {}) {
  const db = options.db || defaultDb;
  const ai = options.ai || defaultAi;
  const prompts = options.prompts || defaultPrompts;
  const env = options.env || process.env;
  const staticDir = options.staticDir || path.join(__dirname, 'public');
  const enableCleanupTimer = options.enableCleanupTimer !== false;
  const setIntervalFn = options.setIntervalFn || setInterval;
  const clearIntervalFn = options.clearIntervalFn || clearInterval;

  const app = express();
  const chapterIndexCache = new Map();
  const lector = createLector(db, options.logLector);
  const dialogue = createLectorDialogue(db, lector, options.logLector);

  function buildResolvedBasePath(req) {
    return getBasePath(req, env);
  }

  // Resolve the effective story intent. When a story references another story as
  // its intent, that story's manuscript is used; otherwise the inline value is kept.
  // Resolution is one level deep (no recursion) and scoped to the owning user.
  function resolveStoryIntent(userId, storyId, inlineFallback) {
    if (!storyId) return inlineFallback;
    const story = db.getStory(storyId, userId);
    if (!story || !story.intent_story_id) return inlineFallback;
    const referenced = db.getStory(story.intent_story_id, userId);
    if (!referenced) return inlineFallback;
    return referenced.content_markdown || '';
  }

  function firstNonEmptyLine(text) {
    if (typeof text !== 'string') return '';
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) return trimmed;
    }
    return '';
  }

  // A short human label for a story: its title, else its opening line, else a fallback.
  function storyDisplayLabel(story) {
    if (!story) return 'Untitled story';
    const title = typeof story.title === 'string' ? story.title.trim() : '';
    if (title) return title;
    const opening = firstNonEmptyLine(story.content_markdown || '');
    if (opening) return opening.length > 80 ? `${opening.slice(0, 77)}...` : opening;
    return 'Untitled story';
  }

  // Stories that use the given story as their intent. When non-empty, the given
  // story is a "meta story" describing the plot for each returned target.
  function getIntentTargets(userId, storyId) {
    if (!storyId || typeof db.getStoriesUsingIntent !== 'function') return [];
    return db.getStoriesUsingIntent(storyId, userId) || [];
  }

  function getCachedChapterData(story) {
    const cached = chapterIndexCache.get(story.id);
    if (cached && cached.lastModified === story.last_modified && cached.content === story.content_markdown) {
      return cached;
    }

    const parsed = {
      content: story.content_markdown || '',
      chapters: chapters.parseChapters(story.content_markdown || ''),
      lastModified: story.last_modified,
    };
    chapterIndexCache.set(story.id, parsed);
    return parsed;
  }

  function buildStoryResponse(story, userId) {
    const chapterData = getCachedChapterData(story);
    const intentFor = userId
      ? getIntentTargets(userId, story.id).map((target) => ({
          id: target.id,
          label: storyDisplayLabel(target),
        }))
      : [];
    return {
      ...story,
      chapters: chapterData.chapters,
      intent_for: intentFor,
    };
  }

  // Trust first proxy (nginx) so X-Forwarded-For is used for rate limiting and client IP.
  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Allow local direct access via subpath (e.g. http://localhost:3005/signet/app) without nginx path stripping.
  const localPrefixAliases = (env.LOCAL_PATH_ALIASES || '/signet')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => (v.startsWith('/') ? v : `/${v}`))
    .map((v) => v.replace(/\/$/, ''));

  app.use((req, _res, next) => {
    const envBase = (env.BASE_PATH || '').trim().replace(/\/$/, '');
    const prefixes = envBase ? [envBase, ...localPrefixAliases] : localPrefixAliases;
    for (const prefix of prefixes) {
      if (!prefix || prefix === '/') continue;
      if (req.url === prefix || req.url.startsWith(`${prefix}/`)) {
        req.basePathPrefix = prefix;
        req.url = req.url.slice(prefix.length) || '/';
        break;
      }
    }
    next();
  });

  app.use(express.static(staticDir));

  const enterLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Too many attempts. Please try again later.',
  });

  function requireAuth(req, res, next) {
    const sessionId = req.cookies.session;
    if (!sessionId) return res.status(401).json({ error: 'Not authenticated' });
    const session = db.findValidSession(sessionId);
    if (!session) {
      res.clearCookie('session', { path: buildResolvedBasePath(req) || '/' });
      return res.status(401).json({ error: 'Session expired' });
    }
    req.userId = session.user_id;
    req.sessionId = session.id;
    req.userTier = db.getUserTier(session.user_id);
    next();
  }

  app.get('/enter/:accessKey', enterLimiter, (req, res) => {
    const hash = db.hashAccessKey(req.params.accessKey);
    const user = db.findUserByAccessKeyHash(hash);
    if (!user) return res.status(404).send(renderErrorPage('Access key not recognized.'));
    const session = db.createSession(user.id);
    const basePath = buildResolvedBasePath(req);
    res.cookie('session', session.id, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'Lax',
      maxAge: db.SESSION_DURATION_MS,
      path: basePath || '/',
    });
    res.redirect(`${basePath}/app`);
  });

  app.get('/app', (req, res) => {
    const sessionId = req.cookies.session;
    if (!sessionId || !db.findValidSession(sessionId)) {
      return res.status(401).send(renderErrorPage('Please use your personal access link to enter.'));
    }
    res.sendFile(path.join(staticDir, 'app.html'));
  });

  app.get('/api/me', requireAuth, (req, res) => {
    const d = db.getDb();
    const user = d.prepare('SELECT id, name FROM users WHERE id = ?').get(req.userId);
    res.json({ user });
  });

  app.get('/api/stories', requireAuth, (req, res) => {
    const stories = db.getUserStories(req.userId);
    res.json({ stories });
  });

  app.post('/api/stories', requireAuth, (req, res) => {
    const existingStories = db.getUserStories(req.userId);
    const isFirstStory = existingStories.length === 0;
    const story = db.createStory(req.userId, {
      title: typeof req.body.title === 'string' ? req.body.title : '',
      author: typeof req.body.author === 'string' ? req.body.author : '',
      initialContent: isFirstStory ? db.FIRST_STORY_STARTER_MANUSCRIPT : '',
    });
    res.json({ story: buildStoryResponse(story, req.userId) });
  });

  app.get('/api/stories/:id', requireAuth, (req, res) => {
    const story = db.getStory(req.params.id, req.userId);
    if (!story) return res.status(404).json({ error: 'Story not found' });
    res.json({ story: buildStoryResponse(story, req.userId) });
  });

  app.put('/api/stories/:id', requireAuth, (req, res) => {
    const story = db.updateStory(req.params.id, req.userId, req.body);
    if (!story) return res.status(404).json({ error: 'Story not found' });
    chapterIndexCache.delete(story.id);
    res.json({ story: buildStoryResponse(story, req.userId) });
  });

  app.delete('/api/stories/:id', requireAuth, (req, res) => {
    const result = db.deleteStory(req.params.id, req.userId);
    if (result.changes === 0) return res.status(404).json({ error: 'Story not found' });
    lector.stop(req.params.id);
    chapterIndexCache.delete(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/stories/:id/chapter-context', requireAuth, (req, res) => {
    const story = db.getStory(req.params.id, req.userId);
    if (!story) return res.status(404).json({ error: 'Story not found' });
    const parsedOffset = Number(req.query.offset);
    if (!Number.isFinite(parsedOffset)) {
      return res.status(400).json({ error: 'offset query parameter is required' });
    }

    const chapterData = getCachedChapterData(story);
    const context = chapters.getChapterContext(chapterData.chapters, parsedOffset);
    res.json({
      current: context.current,
      before: context.before,
      after: context.after,
    });
  });

  const reviewPath = '/api/stories/:id/lector';

  function requireReviewStory(req, res, next) {
    req.reviewStory = db.getStory(req.params.id, req.userId);
    if (!req.reviewStory) return res.status(404).json({ error: 'Story not found' });
    res.set('Cache-Control', 'no-store');
    next();
  }

  app.get(reviewPath, requireAuth, requireReviewStory, (req, res) => {
    res.json({ run: lector.current(req.reviewStory.id) });
  });

  app.post(reviewPath, requireAuth, requireReviewStory, (req, res) => {
    const { id, story_intent } = req.reviewStory;
    const { manuscript, mode, storyIntent } = req.body;
    const inlineIntent = typeof storyIntent === 'string' ? storyIntent : story_intent;
    const intent = resolveStoryIntent(req.userId, id, inlineIntent);
    const model = ai.getLectorModel?.(req.userTier, env);
    const { status, ...payload } = lector.start(id, {
      manuscript, mode,
      intent: typeof intent === 'string' ? intent : '',
      outline: getIntentTargets(req.userId, id).length > 0,
    }, model);
    res.status(status).json(payload);
  });

  app.post(reviewPath + '/:runId/cancel', requireAuth, requireReviewStory, (req, res) => {
    const run = lector.cancel(req.reviewStory.id, req.params.runId);
    if (!run) return res.status(404).json({ error: 'Review not found' });
    res.json({ run });
  });

  app.post(reviewPath + '/:runId/dismiss', requireAuth, requireReviewStory, (req, res) => {
    if (!lector.dismiss(req.reviewStory.id, req.params.runId, req.body.key)) {
      return res.status(404).json({ error: 'Finding not found' });
    }
    res.json({ run: lector.current(req.reviewStory.id) });
  });

  const dialoguePath = reviewPath + '/:runId/findings/:key/dialogue';

  app.get(dialoguePath, requireAuth, requireReviewStory, (req, res) => {
    const thread = dialogue.read(req.reviewStory.id, req.params.runId, req.params.key);
    if (!thread) return res.status(404).json({ error: 'Finding not found' });
    res.json({ thread });
  });

  app.post(dialoguePath, requireAuth, requireReviewStory, async (req, res) => {
    try {
      const { id, story_intent } = req.reviewStory;
      const { manuscript, message, storyIntent } = req.body;
      const inlineIntent = typeof storyIntent === 'string' ? storyIntent : story_intent;
      const { status, ...payload } = await dialogue.reply({
        storyId: id,
        runId: req.params.runId,
        key: req.params.key,
        manuscript,
        message,
        intent: resolveStoryIntent(req.userId, id, inlineIntent),
        model: ai.getLectorModel?.(req.userTier, env),
      });
      res.status(status).json(payload);
    } catch {
      res.status(500).json({ error: 'Could not open the review conversation.' });
    }
  });

  app.post('/api/continue', requireAuth, async (req, res) => {
    if (!ai.configured) return res.status(500).json({ error: 'AI not configured' });
    const { precedingText, followingText, storyIntent, storyId, mode } = req.body;
    if (!precedingText) return res.status(400).json({ error: 'No text provided' });

    try {
      const intentTargets = getIntentTargets(req.userId, storyId);
      let systemPrompt;
      if (intentTargets.length > 0) {
        systemPrompt = prompts.buildMetaStoryContinuationPrompt(storyDisplayLabel(intentTargets[0]), mode);
      } else {
        const effectiveIntent = resolveStoryIntent(req.userId, storyId, storyIntent);
        systemPrompt = prompts.buildContinuationPrompt(effectiveIntent, mode);
      }
      const userContent = prompts.buildContinuationUserMessage(precedingText, followingText, mode);
      const result = await ai.chat(systemPrompt, userContent, req.userTier, req.userId);
      res.json({ sentence: result });
    } catch (err) {
      console.error('Continuation error:', err);
      res.status(500).json({ error: 'Failed to generate continuation' });
    }
  });

  app.post('/api/continue-premium', requireAuth, async (req, res) => {
    if (!ai.configured) return res.status(500).json({ error: 'AI not configured' });
    const { precedingText, followingText, storyIntent, storyId, mode } = req.body;
    if (!precedingText) return res.status(400).json({ error: 'No text provided' });

    try {
      const intentTargets = getIntentTargets(req.userId, storyId);
      let systemPrompt;
      if (intentTargets.length > 0) {
        systemPrompt = prompts.buildMetaStoryPremiumContinuationPrompt(storyDisplayLabel(intentTargets[0]), mode);
      } else {
        const effectiveIntent = resolveStoryIntent(req.userId, storyId, storyIntent);
        systemPrompt = prompts.buildPremiumContinuationPrompt(effectiveIntent, mode);
      }
      const userContent = prompts.buildPremiumContinuationUserMessage(precedingText, followingText, mode);
      if (DEBUG_PREMIUM_CONTINUATION) {
        console.log('\n=== PREMIUM CONTINUATION — SYSTEM PROMPT ===\n' + systemPrompt);
        console.log('\n=== PREMIUM CONTINUATION — USER MESSAGE ===\n' + userContent);
      }
      const raw = await ai.chatPremium(systemPrompt, userContent, req.userTier, req.userId);
      const parsed = prompts.parsePremiumContinuationResult(raw);
      if (DEBUG_PREMIUM_CONTINUATION) {
        console.log('\n=== PREMIUM CONTINUATION — RAW LLM RESPONSE ===\n' + raw);
        console.log('\n=== PREMIUM CONTINUATION — SELECTED SENTENCE (score ' + (parsed.score ?? 'n/a') + ') ===\n' + parsed.sentence + '\n');
      }
      res.json({ sentence: parsed.sentence });
    } catch (err) {
      console.error('Premium continuation error:', err);
      res.status(500).json({ error: 'Failed to generate premium continuation' });
    }
  });

  app.post('/api/rewrite', requireAuth, async (req, res) => {
    if (!ai.configured) return res.status(500).json({ error: 'AI not configured' });
    const { selectedText, instruction, fullText, selectionStart, selectionEnd, storyIntent, storyId } = req.body;
    if (!selectedText || !instruction) return res.status(400).json({ error: 'Missing text or instruction' });

    try {
      const effectiveIntent = resolveStoryIntent(req.userId, storyId, storyIntent);
      const selectedHasOuterQuotes = hasOuterMatchingQuotes(selectedText);
      const rewriteContext = buildRewriteContext(fullText, selectionStart, selectionEnd, selectedText);
      const { systemPrompt, userMessage } = buildRewriteMessages(
        selectedText,
        instruction,
        rewriteContext,
        effectiveIntent
      );
      const raw = await ai.chat(systemPrompt, userMessage, req.userTier, req.userId);
      const result = normalizeRewriteResult(raw, selectedHasOuterQuotes);
      res.json({ rewritten: result });
    } catch (err) {
      console.error('Rewrite error:', err);
      res.status(500).json({ error: 'Failed to rewrite' });
    }
  });

  app.post('/api/recall', requireAuth, async (req, res) => {
    if (!ai.configured) return res.status(500).json({ error: 'AI not configured' });
    const {
      selectedText,
      fullText,
      selectionStart,
      selectionEnd,
      storyIntent,
      storyId,
    } = req.body;
    if (!selectedText) return res.status(400).json({ error: 'Missing selected text' });

    try {
      const recallContext = buildRecallContext(fullText, selectionStart, selectionEnd, selectedText);
      if (!recallContext) {
        return res.status(400).json({ error: 'Invalid recall selection' });
      }

      const effectiveIntent = resolveStoryIntent(req.userId, storyId, storyIntent);
      const systemPrompt = prompts.buildRecallPrompt(effectiveIntent);
      const userMessage = prompts.buildRecallUserMessage(selectedText, recallContext);
      const rawResult = typeof ai.chatWithProvider === 'function'
        ? await ai.chatWithProvider(systemPrompt, userMessage, 'openaiMini', req.userId)
        : await ai.chat(systemPrompt, userMessage, req.userTier, req.userId);
      const recall = normalizeRecallResult(rawResult);
      res.json({ recall: recall || null });
    } catch (err) {
      console.error('Recall error:', err);
      res.status(500).json({ error: 'Failed to generate recall' });
    }
  });

  app.get('/', (req, res) => {
    const sessionId = req.cookies.session;
    if (sessionId && db.findValidSession(sessionId)) {
      return res.redirect(`${buildResolvedBasePath(req)}/app`);
    }
    res.send(renderErrorPage('Signet is invitation-only. Please use your personal access link.'));
  });

  const cleanupTimer = enableCleanupTimer
    ? setIntervalFn(() => db.cleanExpiredSessions(), 60 * 60 * 1000)
    : null;

  app.locals.signet = {
    dispose() {
      if (cleanupTimer) clearIntervalFn(cleanupTimer);
      lector.dispose();
    },
    chapterIndexCache,
  };

  return app;
}

module.exports = {
  createApp,
};
