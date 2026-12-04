(function () {
  'use strict';

  window.createSignetLector = function ({ getText, getIntent, getPosition, closeStoryPanel, request }) {
    const el = (id) => document.getElementById(id);
    const options = el('lector-options');
    const modeButtons = [...options.querySelectorAll('[data-lector-mode]')];
    const resume = el('lector-resume');
    const statusBox = el('lector-status');
    const statusText = el('lector-status-text');
    const statusAction = el('lector-status-action');
    const note = el('lector-note');
    const observation = el('lector-observation');
    const editorContainer = el('editor-container');
    const evidence = el('lector-evidence');
    const previous = el('lector-back');
    const next = el('lector-next');
    const dismiss = el('lector-dismiss');
    const noteError = el('lector-error');
    const verdict = el('lector-verdict');
    const replyButton = el('lector-reply');
    const dialogue = el('lector-dialogue');
    const replyForm = el('lector-reply-form');
    const message = el('lector-message');
    const send = el('lector-send');
    const turns = el('lector-turns');
    const replyStatus = el('lector-reply-status');
    let storyId = null;
    let run = null;
    let timer = null;
    let generation = 0;
    let busy = false;
    let currentIndex = -1;
    let evidenceIndex = 0;
    let hasPrevious = false;
    let highlightRange = null;
    let noteAnchor = null;
    let fallbackLines = [];
    let statusHandler = null;
    let conversation = null;

    function path() {
      return '/api/stories/' + encodeURIComponent(storyId) + '/lector';
    }

    function status(message, action, handler) {
      if (statusText.textContent !== message) statusText.textContent = message;
      statusBox.hidden = !message;
      statusAction.hidden = !action;
      statusAction.textContent = action || '';
      statusHandler = handler;
    }

    function refreshControls() {
      resume.hidden = run?.status !== 'completed' || !run.findings.length;
      modeButtons.forEach((button) => { button.disabled = busy || run?.status === 'running'; });
      dismiss.disabled = busy || !highlightRange;
      replyButton.disabled = busy || !highlightRange;
      evidence.disabled = busy;
      next.disabled = busy;
      previous.disabled = busy || !hasPrevious;
    }

    function locate(place, text) {
      const first = text.indexOf(place.anchor);
      if (first < 0 || text.indexOf(place.anchor, first + 1) >= 0) return null;
      const start = first + place.offset;
      return { start, end: start + place.quote.length };
    }

    function locations(finding, text) {
      const matches = finding.evidence.map((place) => locate(place, text));
      return matches.every(Boolean) ? matches : null;
    }

    function clearHighlight() {
      window.CSS?.highlights?.delete('signet-lector');
      fallbackLines.forEach((line) => line.classList.remove('lector-highlight'));
      fallbackLines = [];
      highlightRange = null;
    }

    function highlight(span) {
      const start = getPosition(span.start);
      const end = getPosition(span.end);
      if (!start || !end) return;
      const range = document.createRange();
      range.setStart(start.container, start.offset);
      range.setEnd(end.container, end.offset);
      highlightRange = range;
      if (window.CSS?.highlights && window.Highlight) {
        window.CSS.highlights.set('signet-lector', new window.Highlight(range));
      } else {
        fallbackLines = [...document.querySelectorAll('#editor .editor-line')].filter((line) => range.intersectsNode(line));
        fallbackLines.forEach((line) => line.classList.add('lector-highlight'));
      }
    }

    function paragraphEnd(line) {
      if (line.matches('.chapter-title, .chapter-divider')) return line;
      while (line.nextElementSibling?.matches('.editor-line:not(.chapter-title, .chapter-divider)')
        && line.nextElementSibling.textContent.trim()) {
        line = line.nextElementSibling;
      }
      return line;
    }

    function setNoteAnchor(line) {
      if (noteAnchor === line) return;
      if (noteAnchor) {
        noteAnchor.classList.remove('lector-note-anchor');
        noteAnchor.style.removeProperty('--lector-note-space');
      }
      noteAnchor = line;
      note.hidden = !line;
      if (line) positionNote();
    }

    function positionNote() {
      if (!noteAnchor?.isConnected) return;
      const gap = 8;
      const space = Math.ceil(note.getBoundingClientRect().height) + 2 * gap + 'px';
      if (noteAnchor.style.getPropertyValue('--lector-note-space') !== space) {
        noteAnchor.style.setProperty('--lector-note-space', space);
        noteAnchor.classList.add('lector-note-anchor');
      }
      const top = noteAnchor.getBoundingClientRect().bottom - editorContainer.getBoundingClientRect().top + gap;
      note.style.top = top + 'px';
    }

    function setReplyStatus(text) {
      replyStatus.textContent = text;
      replyStatus.hidden = !text;
    }

    function showVerdict(finding) {
      const label = { revised: 'Revised by the reviewer', withdrawn: 'Withdrawn by the reviewer' };
      verdict.textContent = label[finding.verdict] || '';
      verdict.hidden = !verdict.textContent;
    }

    function closeConversation() {
      if (!conversation) return;
      conversation = null;
      dialogue.hidden = true;
      replyButton.setAttribute('aria-expanded', 'false');
      turns.replaceChildren();
      message.value = '';
      setReplyStatus('');
    }

    function renderThread(thread, previousLength = 0) {
      const fragment = document.createDocumentFragment();
      for (const turn of thread.turns.slice(previousLength)) {
        const item = document.createElement('div');
        item.className = 'lector-turn';
        for (const [label, text] of [['You', turn.author], ['Reviewer', turn.reply]]) {
          const name = document.createElement('div');
          name.className = 'lector-turn-name';
          name.textContent = label;
          const paragraph = document.createElement('p');
          paragraph.textContent = text;
          item.append(name, paragraph);
        }
        if (turn.quote) {
          const quote = document.createElement('blockquote');
          quote.textContent = turn.quote;
          item.append(quote);
        }
        fragment.append(item);
      }
      turns.append(fragment);
    }

    function setConversationBusy(isBusy) {
      send.disabled = isBusy;
      message.readOnly = isBusy;
    }

    async function openConversation() {
      if (conversation) {
        closeConversation();
        return;
      }
      const finding = run?.findings[currentIndex];
      if (!finding || note.hidden) return;
      const endpoint = path() + '/' + run.id + '/findings/' + finding.key + '/dialogue';
      const view = { endpoint, finding, loading: true };
      conversation = view;
      dialogue.hidden = false;
      replyButton.setAttribute('aria-expanded', 'true');
      setConversationBusy(true);
      setReplyStatus('Loading replies…');
      try {
        const data = await request(endpoint);
        if (!data || conversation !== view) return;
        view.thread = data.thread;
        finding.verdict = data.thread.verdict;
        showVerdict(finding);
        renderThread(data.thread);
        setReplyStatus('');
      } catch {
        if (conversation === view) setReplyStatus('Could not load replies. Close and reopen to try again.');
      } finally {
        if (conversation === view) {
          view.loading = false;
          if (view.thread) {
            setConversationBusy(false);
            if (document.activeElement === replyButton) message.focus({ preventScroll: true });
          }
        }
      }
    }

    async function sendReply(event) {
      event.preventDefault();
      const view = conversation;
      const authorMessage = message.value.trim();
      if (!view?.thread || view.loading || !authorMessage || note.hidden) return;
      view.loading = true;
      setConversationBusy(true);
      setReplyStatus('Reviewer is reading…');
      try {
        const data = await request(view.endpoint, {
          method: 'POST',
          body: JSON.stringify({ message: authorMessage, manuscript: getText(), storyIntent: getIntent() }),
        });
        if (!data) return;
        view.finding.verdict = data.thread.verdict;
        if (conversation !== view) {
          if (run?.findings[currentIndex] === view.finding && !note.hidden) showVerdict(view.finding);
          return;
        }
        renderThread(data.thread, view.thread.turns.length);
        view.thread = data.thread;
        showVerdict(view.finding);
        const focusInNote = dialogue.contains(document.activeElement);
        message.value = '';
        setReplyStatus('');
        if (focusInNote) {
          positionNote();
          turns.lastElementChild?.scrollIntoView({ block: 'nearest' });
        }
      } catch (error) {
        if (conversation === view) setReplyStatus(error.message || 'The reviewer could not answer. You can try again.');
      } finally {
        if (conversation === view) {
          view.loading = false;
          setConversationBusy(false);
        }
      }
    }

    function showFinding(scroll, text = getText()) {
      const finding = run?.findings[currentIndex];
      if (!finding) return;
      if (conversation && conversation.finding !== finding) closeConversation();
      clearHighlight();
      const matches = locations(finding, text);
      const span = matches?.[evidenceIndex];
      if (span) highlight(span);
      const endNode = highlightRange?.endContainer;
      const line = (endNode?.nodeType === Node.ELEMENT_NODE ? endNode : endNode?.parentElement)?.closest('.editor-line');
      evidence.hidden = finding.evidence.length < 2;
      if (finding.evidence.length > 2 && evidenceIndex < finding.evidence.length - 1) {
        evidence.textContent = 'View evidence ' + (evidenceIndex + 1) + ' of ' + (finding.evidence.length - 1);
      } else {
        evidence.textContent = evidenceIndex ? 'Back to finding' : 'View other passage';
      }
      hasPrevious = run.findings.slice(0, currentIndex).some((item) => locations(item, text));
      const hasNext = run.findings.slice(currentIndex + 1).some((item) => locations(item, text));
      next.textContent = hasNext ? 'Next' : 'Finish';
      if (!line) {
        closeConversation();
        setNoteAnchor(null);
        status('The text around this finding has changed.', next.textContent, () => move(1));
        refreshControls();
        return;
      }
      status('');
      if (observation.textContent !== finding.note) observation.textContent = finding.note;
      showVerdict(finding);
      const lastLine = paragraphEnd(line);
      setNoteAnchor(lastLine);
      positionNote();
      refreshControls();
      if (scroll) {
        const rect = highlightRange.getBoundingClientRect();
        const viewport = window.visualViewport;
        window.scrollBy(0, rect.top - (viewport?.offsetTop || 0) - (viewport?.height || window.innerHeight) * 0.25);
        // Keep the passage in view when the note wraps on a narrow screen.
        if (note.getBoundingClientRect().top >= (viewport?.offsetTop || 0) + (viewport?.height || window.innerHeight)) {
          lastLine.scrollIntoView({ block: 'center' });
        }
      }
    }

    function endReview(message = '') {
      closeConversation();
      setNoteAnchor(null);
      noteError.hidden = true;
      currentIndex = -1;
      evidenceIndex = 0;
      hasPrevious = false;
      clearHighlight();
      status(message);
      refreshControls();
    }

    function move(step) {
      noteError.hidden = true;
      const text = getText();
      for (let i = currentIndex + step; i >= 0 && i < run.findings.length; i += step) {
        if (!locations(run.findings[i], text)) continue;
        currentIndex = i;
        evidenceIndex = 0;
        showFinding(true, text);
        return;
      }
      if (step > 0) {
        const message = currentIndex >= 0 ? 'Review complete.' : 'The passages in this review have changed.';
        endReview(message);
      }
    }

    function openFindings() {
      closeStoryPanel();
      currentIndex = -1;
      move(1);
    }

    function renderRun() {
      refreshControls();
      if (!run) return;
      if (run.status === 'running') {
        status('Reading manuscript…', 'Cancel', () => changeRun('cancel'));
      } else if (run.status === 'completed') {
        if (run.findings.length) status('Manuscript reviewed.', 'View findings', openFindings);
        else status('No supported findings.');
      } else if (run.status === 'failed') {
        status('Review could not finish.', 'Retry', () => start(run.mode));
      } else {
        status('Review cancelled.');
      }
    }

    function schedulePoll() {
      clearTimeout(timer);
      if (run?.status === 'running') timer = setTimeout(refreshRun, 1250);
    }

    async function refreshRun() {
      clearTimeout(timer);
      if (!storyId || busy) return;
      const version = ++generation;
      try {
        const data = await request(path());
        if (!data || version !== generation) return;
        const changed = run?.id !== data.run?.id || run?.status !== data.run?.status
          || run?.findings.length !== data.run?.findings.length;
        if (changed) {
          endReview();
          run = data.run;
          renderRun();
        }
      } catch {
        if (version === generation && run?.status === 'running') {
          status('Waiting to reconnect…', 'Cancel', () => changeRun('cancel'));
        }
      } finally {
        if (version === generation) schedulePoll();
      }
    }

    async function start(mode) {
      if (busy) return;
      closeStoryPanel();
      endReview();
      const version = ++generation;
      busy = true;
      clearTimeout(timer);
      refreshControls();
      status('Starting review…');
      try {
        const data = await request(path(), {
          method: 'POST',
          body: JSON.stringify({ manuscript: getText(), storyIntent: getIntent(), mode }),
        });
        if (!data || version !== generation) return;
        run = data.run;
        renderRun();
      } catch (error) {
        if (version !== generation) return;
        status(error.message || 'Review could not start.');
        if (error.status === 409) {
          busy = false;
          void refreshRun();
        }
      } finally {
        if (version === generation) {
          busy = false;
          refreshControls();
          schedulePoll();
        }
      }
    }

    async function changeRun(action, body) {
      if (busy || !run) return;
      const version = ++generation;
      busy = true;
      clearTimeout(timer);
      refreshControls();
      try {
        const data = await request(path() + '/' + run.id + '/' + action, {
          method: 'POST',
          body: JSON.stringify(body || {}),
        });
        if (!data || version !== generation) return;
        run = data.run;
        if (action === 'dismiss' && currentIndex >= 0) {
          currentIndex -= 1;
          if (!run.findings.length) endReview('Review complete.');
          else move(1);
        } else if (action === 'cancel') renderRun();
      } catch {
        if (version !== generation) return;
        if (!note.hidden) {
          noteError.textContent = 'Could not save your decision. Try again.';
          noteError.hidden = false;
        } else if (action === 'cancel') {
          status('Could not cancel review.', 'Cancel', () => changeRun('cancel'));
        }
      } finally {
        if (version === generation) {
          busy = false;
          refreshControls();
          schedulePoll();
        }
      }
    }

    modeButtons.forEach((button) => {
      button.addEventListener('click', () => start(button.dataset.lectorMode));
    });
    resume.addEventListener('click', openFindings);
    statusAction.addEventListener('click', () => statusHandler?.());
    evidence.addEventListener('click', () => {
      evidenceIndex = (evidenceIndex + 1) % run.findings[currentIndex].evidence.length;
      showFinding(true);
    });
    previous.addEventListener('click', () => move(-1));
    next.addEventListener('click', () => move(1));
    replyButton.addEventListener('click', openConversation);
    replyForm.addEventListener('submit', sendReply);
    dialogue.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeConversation();
        replyButton.focus({ preventScroll: true });
      } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        event.stopPropagation();
        replyForm.requestSubmit();
      }
    });
    dismiss.addEventListener('click', () => changeRun('dismiss', { key: run.findings[currentIndex].key }));
    el('lector-close').addEventListener('click', () => endReview());
    window.addEventListener('resize', positionNote);
    const noteSize = new ResizeObserver(positionNote);
    noteSize.observe(note);
    document.fonts?.ready.then(positionNote);

    return {
      setStory(id) {
        if (storyId === id) return;
        generation += 1;
        busy = false;
        storyId = id;
        run = null;
        options.open = false;
        endReview();
        refreshControls();
        void refreshRun();
      },
      editorChanged() {
        if (currentIndex >= 0) showFinding(false);
      },
      close() {
        if (currentIndex >= 0) endReview();
      },
      refreshRun,
    };
  };
})();
