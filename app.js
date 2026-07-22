/* ============================================================
   MARGINALIA — app logic
   A generic, reusable literary annotation template.
   Everything persists to localStorage only. Nothing is
   transmitted anywhere, except the optional live-transcription
   feature, which uses the browser's own speech service.
   ============================================================ */

(function () {
  "use strict";

  /* ---------------- storage keys ---------------- */
  const K_CONFIG = "marginalia_config_v1";
  const K_JOURNAL = "marginalia_journal_v1";
  const K_PROGRESS = "marginalia_progress_v1";

  /* ---------------- default lenses ---------------- */
  function defaultLenses() {
    return [
      { id: "imagery", name: "Imagery", color: "#6B7FA6", prompt: "What sensory details stand out here, and what do they evoke?" },
      { id: "symbolism", name: "Symbolism", color: "#435F4C", prompt: "What might this object, image, or action represent beyond itself?" },
      { id: "voice", name: "Character Voice", color: "#9C4A3B", prompt: "What does this passage reveal about how this character thinks or speaks?" },
      { id: "structure", name: "Structure & Form", color: "#8A6E9E", prompt: "Why might the author have shaped this passage or section this way?" },
      { id: "diction", name: "Diction & Style", color: "#B08B3F", prompt: "What's distinctive about the word choice or sentence rhythm here?" },
      { id: "theme", name: "Theme", color: "#4A8B8B", prompt: "What larger idea or question does this passage connect to?" },
      { id: "foreshadow", name: "Foreshadowing", color: "#A65D8A", prompt: "What might this be hinting at or setting up?" },
      { id: "personal", name: "Personal Connection", color: "#6E6456", prompt: "What does this bring up for you, personally?" }
    ];
  }

  const SAMPLE_TEXT =
`# A Short Sample

The lake had been still all morning, the kind of stillness that made the herons look painted on. Mara sat at the end of the dock with her boots off, and she did not know yet that this would be the last quiet hour of the summer.

Her father had always said the water told you what kind of day it would be, if you knew how to read it. She had never quite believed him. She believed him now, watching the surface go from glass to a thousand small, nervous wrinkles.

---

# The Storm

By noon the sky had turned the color of a bruise, and the wind came down off the ridge like something that had been let off a chain. Mara ran for the boathouse, counting the seconds between the light and the sound the way her father taught her, though she had lost count somewhere around eleven.

Inside, the old boat knocked against its trailer, patient as a heartbeat. She sat with her back against the hull and waited, and for the first time in her life the waiting itself felt like a kind of growing up.

---

# After

When it was over, the lake did not look like it had done anything at all. That was the part nobody warned her about — how ordinary the world could look, five minutes after it had tried to take something from you.

She walked back out onto the dock. Her boots were still there, exactly where she'd left them.`;

  /* ---------------- state ---------------- */
  let config = null;      // { title, author, byline, sections:[{heading, paragraphs:[]}], lenses:[] }
  let journal = [];        // array of annotation objects
  let progress = { sectionIndex: 0, fontScale: 1 };

  let currentTagContext = null; // { sectionIndex, paragraphIndex, passage }
  let mediaRecorder = null;
  let recordedChunks = [];
  let recordedAudioDataUrl = null;
  let recognition = null;
  let recordTimeout = null;
  let selectedLensId = null;

  /* ---------------- utilities ---------------- */
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function announce(msg) {
    const el = document.getElementById("live-region");
    el.textContent = "";
    window.setTimeout(() => { el.textContent = msg; }, 30);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function saveConfig() { localStorage.setItem(K_CONFIG, JSON.stringify(config)); }
  function saveJournal() { localStorage.setItem(K_JOURNAL, JSON.stringify(journal)); }
  function saveProgress() { localStorage.setItem(K_PROGRESS, JSON.stringify(progress)); }

  function loadAll() {
    try { config = JSON.parse(localStorage.getItem(K_CONFIG) || "null"); } catch (e) { config = null; }
    try { journal = JSON.parse(localStorage.getItem(K_JOURNAL) || "[]"); } catch (e) { journal = []; }
    try { progress = JSON.parse(localStorage.getItem(K_PROGRESS) || "null") || { sectionIndex: 0, fontScale: 1 }; } catch (e) { progress = { sectionIndex: 0, fontScale: 1 }; }
  }

  /* ---------------- text parsing ---------------- */
  function parseText(raw, autoSplitSize) {
    const normalized = raw.replace(/\r\n/g, "\n").trim();
    let rawSections;
    if (/^\s*---\s*$/m.test(normalized)) {
      rawSections = normalized.split(/\n\s*---\s*\n/);
    } else {
      // auto-split by paragraph count
      const allParas = normalized.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
      rawSections = [];
      const size = Math.max(1, autoSplitSize || 4);
      for (let i = 0; i < allParas.length; i += size) {
        rawSections.push(allParas.slice(i, i + size).join("\n\n"));
      }
      if (rawSections.length === 0) rawSections = [normalized];
    }

    return rawSections.map((chunk, idx) => {
      let text = chunk.trim();
      let heading = "Section " + (idx + 1);
      const headingMatch = text.match(/^#\s+(.+)\n?/);
      if (headingMatch) {
        heading = headingMatch[1].trim();
        text = text.slice(headingMatch[0].length).trim();
      }
      const paragraphs = text.split(/\n{2,}/).map(p => p.replace(/\n/g, " ").trim()).filter(Boolean);
      return { heading, paragraphs: paragraphs.length ? paragraphs : ["(empty section)"] };
    });
  }

  /* ============================================================
     SETUP SCREEN
     ============================================================ */
  let setupLenses = defaultLenses();

  function renderLensEditor(containerEl, lensesArr, onChange) {
    containerEl.innerHTML = "";
    lensesArr.forEach((lens, i) => {
      const row = document.createElement("div");
      row.className = "lens-row";
      row.innerHTML = `
        <input type="color" class="lens-swatch" value="${lens.color}" aria-label="Color for ${escapeHtml(lens.name)}">
        <div class="lens-fields">
          <input type="text" class="lens-name" value="${escapeHtml(lens.name)}" aria-label="Lens name">
          <input type="text" class="lens-prompt" value="${escapeHtml(lens.prompt)}" aria-label="Reflection prompt">
        </div>
        <button type="button" class="btn btn-sm btn-ghost" aria-label="Remove lens">✕</button>
      `;
      const colorInput = row.querySelector(".lens-swatch");
      const nameInput = row.querySelector(".lens-name");
      const promptInput = row.querySelector(".lens-prompt");
      const removeBtn = row.querySelector("button");

      colorInput.addEventListener("input", () => { lens.color = colorInput.value; onChange && onChange(); });
      nameInput.addEventListener("input", () => { lens.name = nameInput.value; onChange && onChange(); });
      promptInput.addEventListener("input", () => { lens.prompt = promptInput.value; onChange && onChange(); });
      removeBtn.addEventListener("click", () => {
        lensesArr.splice(i, 1);
        renderLensEditor(containerEl, lensesArr, onChange);
        onChange && onChange();
      });

      containerEl.appendChild(row);
    });
  }

  function initSetupScreen() {
    const listEl = document.getElementById("lens-list-setup");
    renderLensEditor(listEl, setupLenses);

    document.getElementById("add-lens-setup").addEventListener("click", () => {
      setupLenses.push({ id: uid(), name: "New lens", color: "#6B7FA6", prompt: "What do you notice here?" });
      renderLensEditor(listEl, setupLenses);
    });
    document.getElementById("restore-lenses-setup").addEventListener("click", () => {
      setupLenses = defaultLenses();
      renderLensEditor(listEl, setupLenses);
    });
    document.getElementById("load-sample-btn").addEventListener("click", () => {
      document.getElementById("meta-title").value = "A Short Sample";
      document.getElementById("meta-author").value = "Marginalia";
      document.getElementById("paste-text").value = SAMPLE_TEXT;
    });

    document.getElementById("setup-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const title = document.getElementById("meta-title").value.trim();
      const author = document.getElementById("meta-author").value.trim();
      const byline = document.getElementById("meta-byline").value.trim();
      const raw = document.getElementById("paste-text").value;
      const autoSize = parseInt(document.getElementById("auto-split-size").value, 10) || 4;
      const errEl = document.getElementById("setup-error");

      if (!title || !raw.trim()) {
        errEl.textContent = "Please add a title and paste in the text before starting.";
        errEl.classList.add("show");
        return;
      }
      errEl.classList.remove("show");

      const sections = parseText(raw, autoSize);
      config = {
        title, author, byline,
        sections,
        lenses: setupLenses.length ? setupLenses.map(l => ({ ...l })) : defaultLenses()
      };
      journal = [];
      progress = { sectionIndex: 0, fontScale: 1 };
      saveConfig(); saveJournal(); saveProgress();
      enterReader();
    });
  }

  /* ============================================================
     READER SCREEN
     ============================================================ */
  function enterReader() {
    document.getElementById("setup-screen").hidden = true;
    document.getElementById("reader-screen").hidden = false;
    document.getElementById("topbar-title").textContent = config.title;
    document.documentElement.style.setProperty("--font-scale", progress.fontScale || 1);
    renderContentsList();
    renderSection(progress.sectionIndex || 0);
    updateJournalCount();
  }

  function renderContentsList() {
    const ul = document.getElementById("contents-list");
    ul.innerHTML = "";
    config.sections.forEach((sec, i) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      const count = journal.filter(a => a.sectionIndex === i).length;
      btn.innerHTML = `<span>${escapeHtml(sec.heading)}</span><span class="sec-count">${count ? count + " tag" + (count > 1 ? "s" : "") : ""}</span>`;
      btn.setAttribute("aria-current", String(i === progress.sectionIndex));
      btn.addEventListener("click", () => { renderSection(i); closeDrawer(); });
      li.appendChild(btn);
      ul.appendChild(li);
    });
  }

  function renderSection(index) {
    if (index < 0 || index >= config.sections.length) return;
    progress.sectionIndex = index;
    saveProgress();
    const sec = config.sections[index];

    document.getElementById("section-meta").textContent = `Section ${index + 1} of ${config.sections.length}`;
    document.getElementById("section-heading").textContent = sec.heading;
    document.getElementById("progress-label").textContent = `Section ${index + 1} of ${config.sections.length}`;
    document.getElementById("prev-section-btn").disabled = index === 0;
    document.getElementById("next-section-btn").disabled = index === config.sections.length - 1;

    const wrap = document.getElementById("section-paragraphs");
    wrap.innerHTML = "";
    sec.paragraphs.forEach((para, pIdx) => {
      const row = document.createElement("div");
      row.className = "para-row";

      const margin = document.createElement("div");
      margin.className = "para-margin";

      const tagBtn = document.createElement("button");
      tagBtn.className = "tag-btn";
      tagBtn.type = "button";
      tagBtn.textContent = "¶";
      tagBtn.setAttribute("aria-label", `Tag paragraph ${pIdx + 1}`);
      tagBtn.addEventListener("click", () => openTagModal(index, pIdx, para));
      margin.appendChild(tagBtn);

      const anns = journal.filter(a => a.sectionIndex === index && a.paragraphIndex === pIdx);
      anns.forEach(a => {
        const tick = document.createElement("span");
        tick.className = "margin-tick";
        tick.style.background = lensColor(a.lensId);
        tick.title = lensName(a.lensId);
        margin.appendChild(tick);
      });

      const textEl = document.createElement("p");
      textEl.className = "para-text" + (anns.length ? " has-annotation" : "");
      textEl.textContent = para;
      textEl.dataset.sectionIndex = String(index);
      textEl.dataset.paragraphIndex = String(pIdx);

      row.appendChild(margin);
      row.appendChild(textEl);
      wrap.appendChild(row);
    });

    document.getElementById("reading-scroller").scrollTop = 0;
    renderContentsList();
    announce(`Section ${index + 1} of ${config.sections.length}: ${sec.heading}`);
  }

  function lensById(id) { return (config.lenses || []).find(l => l.id === id); }
  function lensColor(id) { const l = lensById(id); return l ? l.color : "#8C8577"; }
  function lensName(id) { const l = lensById(id); return l ? l.name : "Unknown lens"; }

  function updateJournalCount() {
    document.getElementById("journal-count").textContent = String(journal.length);
  }

  /* -------- text-selection floating tag button -------- */
  function initSelectionTagging() {
    const scroller = document.getElementById("reading-scroller");
    const floatBtn = document.getElementById("float-tag-btn");
    let pendingSelection = null;

    document.addEventListener("mouseup", handleMaybeSelection);
    document.addEventListener("touchend", handleMaybeSelection);

    function handleMaybeSelection(e) {
      if (floatBtn.contains(e.target)) return;
      window.setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) { floatBtn.hidden = true; pendingSelection = null; return; }
        const text = sel.toString().trim();
        if (!text) { floatBtn.hidden = true; return; }
        const range = sel.getRangeAt(0);
        let node = range.startContainer;
        let el = node.nodeType === 3 ? node.parentElement : node;
        const paraEl = el && el.closest ? el.closest(".para-text") : null;
        if (!paraEl) { floatBtn.hidden = true; return; }

        pendingSelection = {
          sectionIndex: parseInt(paraEl.dataset.sectionIndex, 10),
          paragraphIndex: parseInt(paraEl.dataset.paragraphIndex, 10),
          text
        };
        const rect = range.getBoundingClientRect();
        floatBtn.style.top = (window.scrollY + rect.top - 42) + "px";
        floatBtn.style.left = Math.max(8, rect.left + window.scrollX) + "px";
        floatBtn.hidden = false;
      }, 5);
    }

    floatBtn.addEventListener("click", () => {
      if (!pendingSelection) return;
      openTagModal(pendingSelection.sectionIndex, pendingSelection.paragraphIndex, pendingSelection.text);
      floatBtn.hidden = true;
      window.getSelection().removeAllRanges();
    });

    scroller.addEventListener("scroll", () => { floatBtn.hidden = true; });
  }

  /* ============================================================
     TAG MODAL
     ============================================================ */
  function openTagModal(sectionIndex, paragraphIndex, passageText) {
    currentTagContext = { sectionIndex, paragraphIndex };
    selectedLensId = (config.lenses[0] && config.lenses[0].id) || null;
    document.getElementById("tag-passage").value = passageText;
    const reflectionEl = document.getElementById("tag-reflection");
    reflectionEl.value = "";
    delete reflectionEl.dataset.liveTranscript;
    resetAudioUI();

    const picker = document.getElementById("tag-lens-picker");
    picker.innerHTML = "";
    config.lenses.forEach(lens => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "lens-chip";
      chip.textContent = lens.name;
      chip.dataset.lensId = lens.id;
      chip.style.background = lens.id === selectedLensId ? lens.color : "var(--paper-inset)";
      chip.setAttribute("aria-pressed", String(lens.id === selectedLensId));
      chip.addEventListener("click", () => {
        selectedLensId = lens.id;
        Array.from(picker.children).forEach(c => {
          const isSel = c.dataset.lensId === selectedLensId;
          c.setAttribute("aria-pressed", String(isSel));
          const l = lensById(c.dataset.lensId);
          c.style.background = isSel ? l.color : "var(--paper-inset)";
          c.style.color = isSel ? "#fff" : "var(--ink)";
        });
        document.getElementById("tag-lens-prompt").textContent = lensById(selectedLensId).prompt;
      });
      picker.appendChild(chip);
    });
    document.getElementById("tag-lens-prompt").textContent = selectedLensId ? lensById(selectedLensId).prompt : "";

    document.getElementById("tag-modal").hidden = false;
    document.getElementById("tag-passage").focus();
  }

  function closeTagModal() {
    stopRecording(true);
    document.getElementById("tag-modal").hidden = true;
    currentTagContext = null;
  }

  function resetAudioUI() {
    recordedAudioDataUrl = null;
    recordedChunks = [];
    document.getElementById("audio-preview").style.display = "none";
    document.getElementById("audio-preview").src = "";
    document.getElementById("rec-status").textContent = "";
    document.getElementById("rec-dot").classList.remove("live");
    document.getElementById("record-btn").textContent = "● Record";
    document.getElementById("transcribe-live").checked = false;
  }

  function initTagModal() {
    document.getElementById("tag-modal-close").addEventListener("click", closeTagModal);
    document.getElementById("tag-cancel-btn").addEventListener("click", closeTagModal);

    document.getElementById("tag-save-btn").addEventListener("click", () => {
      if (!currentTagContext) return;
      if (!selectedLensId) { announce("Please choose a lens before saving."); return; }
      const passage = document.getElementById("tag-passage").value.trim();
      const reflection = document.getElementById("tag-reflection").value.trim();
      if (!passage) { announce("The passage can't be empty."); return; }

      const entry = {
        id: uid(),
        sectionIndex: currentTagContext.sectionIndex,
        paragraphIndex: currentTagContext.paragraphIndex,
        lensId: selectedLensId,
        passage,
        reflection,
        transcript: document.getElementById("tag-reflection").dataset.liveTranscript || "",
        audio: recordedAudioDataUrl,
        timestamp: new Date().toISOString()
      };
      journal.push(entry);
      saveJournal();
      updateJournalCount();
      renderSection(progress.sectionIndex);
      closeTagModal();
      announce("Annotation saved to your journal.");
    });

    // audio recording
    const recordBtn = document.getElementById("record-btn");
    recordBtn.addEventListener("click", () => {
      if (mediaRecorder && mediaRecorder.state === "recording") {
        stopRecording(false);
      } else {
        startRecording();
      }
    });
  }

  function startRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      document.getElementById("rec-status").textContent = "Audio recording isn't supported in this browser.";
      return;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
      recordedChunks = [];
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) recordedChunks.push(e.data); };
      mediaRecorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(recordedChunks, { type: "audio/webm" });
        const reader = new FileReader();
        reader.onload = () => {
          recordedAudioDataUrl = reader.result;
          const audioEl = document.getElementById("audio-preview");
          audioEl.src = recordedAudioDataUrl;
          audioEl.style.display = "inline-block";
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorder.start();
      document.getElementById("rec-dot").classList.add("live");
      document.getElementById("record-btn").textContent = "■ Stop";
      document.getElementById("rec-status").textContent = "Recording… (up to 2 min)";

      if (document.getElementById("transcribe-live").checked) startLiveTranscription();

      recordTimeout = window.setTimeout(() => stopRecording(false), 120000);
    }).catch(() => {
      document.getElementById("rec-status").textContent = "Microphone access was denied or is unavailable.";
    });
  }

  function stopRecording(silent) {
    if (recordTimeout) { clearTimeout(recordTimeout); recordTimeout = null; }
    if (mediaRecorder && mediaRecorder.state === "recording") mediaRecorder.stop();
    if (recognition) { try { recognition.stop(); } catch (e) {} }
    document.getElementById("rec-dot").classList.remove("live");
    document.getElementById("record-btn").textContent = "● Record";
    if (!silent) document.getElementById("rec-status").textContent = "Recording saved.";
  }

  function startLiveTranscription() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      document.getElementById("rec-status").textContent = "Recording… (live transcription isn't supported in this browser)";
      return;
    }
    recognition = new SR();
    recognition.continuous = true;
    recognition.interimResults = true;
    let finalText = "";
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += t + " ";
        else interim += t;
      }
      const reflectionEl = document.getElementById("tag-reflection");
      reflectionEl.dataset.liveTranscript = (finalText + interim).trim();
      if (!reflectionEl.value) reflectionEl.value = (finalText + interim).trim();
    };
    recognition.onerror = () => {};
    try { recognition.start(); } catch (e) {}
  }

  /* ============================================================
     JOURNAL MODAL
     ============================================================ */
  function renderJournalModal() {
    const list = document.getElementById("journal-list");
    list.innerHTML = "";
    if (journal.length === 0) {
      list.innerHTML = `<p class="journal-empty">No annotations yet. Select a passage or use the ¶ button while reading to add one.</p>`;
      return;
    }
    // group by section, in reading order
    const bySection = {};
    journal.forEach(a => { (bySection[a.sectionIndex] = bySection[a.sectionIndex] || []).push(a); });
    Object.keys(bySection).map(Number).sort((a, b) => a - b).forEach(secIdx => {
      const heading = document.createElement("h3");
      heading.style.fontSize = "1rem";
      heading.style.marginTop = "1.2em";
      heading.textContent = config.sections[secIdx] ? config.sections[secIdx].heading : `Section ${secIdx + 1}`;
      list.appendChild(heading);
      bySection[secIdx].forEach(a => {
        const item = document.createElement("div");
        item.className = "journal-item";
        const date = new Date(a.timestamp);
        item.innerHTML = `
          <div class="journal-item-head">
            <span class="lens-chip" style="background:${lensColor(a.lensId)};color:#fff;">${escapeHtml(lensName(a.lensId))}</span>
            <span class="journal-meta">Paragraph ${a.paragraphIndex + 1} · ${date.toLocaleString()}</span>
          </div>
          <div class="journal-passage">"${escapeHtml(a.passage)}"</div>
          ${a.reflection ? `<div class="journal-reflection">${escapeHtml(a.reflection)}</div>` : ""}
          ${a.audio ? `<audio controls src="${a.audio}" style="height:2rem;margin-top:0.4em;"></audio>` : ""}
        `;
        const delBtn = document.createElement("button");
        delBtn.className = "btn btn-sm btn-ghost";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", () => {
          journal = journal.filter(j => j.id !== a.id);
          saveJournal();
          updateJournalCount();
          renderJournalModal();
          renderSection(progress.sectionIndex);
        });
        item.querySelector(".journal-item-head").appendChild(delBtn);
        list.appendChild(item);
      });
    });
  }

  /* ============================================================
     EXPORT
     ============================================================ */
  function buildReportDocument(opts) {
    const { name, course, includeTimestamps, includeHighlights, includeAudio } = opts;
    const now = new Date();
    const counts = {};
    journal.forEach(a => { counts[a.lensId] = (counts[a.lensId] || 0) + 1; });
    const maxCount = Math.max(1, ...Object.values(counts));

    const summaryRows = config.lenses.filter(l => counts[l.id]).map(l => `
      <div style="display:flex;align-items:center;gap:0.6em;margin-bottom:0.3em;">
        <span style="width:9rem;font-size:0.85rem;">${escapeHtml(l.name)}</span>
        <div style="flex:1;background:#e8e2d2;border-radius:3px;overflow:hidden;">
          <div style="width:${(counts[l.id] / maxCount) * 100}%;background:${l.color};height:0.9rem;"></div>
        </div>
        <span style="font-family:monospace;font-size:0.8rem;width:2rem;text-align:right;">${counts[l.id]}</span>
      </div>`).join("");

    const bySection = {};
    journal.forEach(a => { (bySection[a.sectionIndex] = bySection[a.sectionIndex] || []).push(a); });

    const sectionsHtml = Object.keys(bySection).map(Number).sort((a, b) => a - b).map(secIdx => {
      const items = bySection[secIdx].map(a => {
        const lens = lensById(a.lensId) || { name: "Unknown", color: "#999" };
        const ts = includeTimestamps ? `<div style="font-size:0.75rem;color:#8C8577;margin-top:0.3em;">Recorded ${new Date(a.timestamp).toLocaleString()}</div>` : "";
        const audio = (includeAudio && a.audio) ? `<audio controls src="${a.audio}" style="margin-top:0.5em;height:2rem;display:block;"></audio>` : "";
        const passageBlock = includeHighlights
          ? `<div style="border-left:4px solid ${lens.color};padding:0.3em 0 0.3em 0.8em;margin:0.5em 0;font-style:italic;">"${escapeHtml(a.passage)}"</div>`
          : `<div style="font-style:italic;margin:0.5em 0;">"${escapeHtml(a.passage)}"</div>`;
        return `
          <div style="margin-bottom:1.1em;padding-bottom:1.1em;border-bottom:1px solid #e0dac8;">
            <span style="display:inline-block;padding:0.15em 0.6em;border-radius:12px;background:${lens.color};color:#fff;font-size:0.75rem;font-weight:600;">${escapeHtml(lens.name)}</span>
            <span style="font-size:0.75rem;color:#8C8577;margin-left:0.5em;">Paragraph ${a.paragraphIndex + 1}</span>
            ${passageBlock}
            ${a.reflection ? `<div>${escapeHtml(a.reflection)}</div>` : "<div style=\"color:#8C8577;font-style:italic;\">(audio reflection only)</div>"}
            ${ts}${audio}
          </div>`;
      }).join("");
      const heading = config.sections[secIdx] ? config.sections[secIdx].heading : `Section ${secIdx + 1}`;
      return `<h2 style="font-family:Georgia,serif;font-size:1.2rem;margin-top:2em;">${escapeHtml(heading)} <span style="font-size:0.8rem;color:#8C8577;font-weight:normal;">Section ${secIdx + 1}</span></h2>${items}`;
    }).join("");

    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<title>${escapeHtml(config.title)} — Reading Journal Report</title>
<style>
  body{ font-family: Georgia, 'Source Serif 4', serif; color:#2B2A28; max-width:760px; margin:2rem auto; padding: 0 1.5rem; line-height:1.6; }
  h1{ font-size:1.7rem; margin-bottom:0.1em; }
  .byline{ color:#5B564B; margin-bottom:1.6em; }
  .meta-block{ font-size:0.9rem; color:#5B564B; border:1px solid #C9C0AC; border-radius:6px; padding:0.9em 1.1em; margin-bottom:1.6em; }
  @media print { body{ margin:0; } }
</style>
</head><body>
  <h1>${escapeHtml(config.title)}</h1>
  <div class="byline">${config.author ? "by " + escapeHtml(config.author) + " · " : ""}Reading Journal Report · generated ${now.toLocaleDateString()}</div>
  <div class="meta-block">
    ${name ? `<div><strong>Student:</strong> ${escapeHtml(name)}</div>` : ""}
    ${course ? `<div><strong>Course / professor:</strong> ${escapeHtml(course)}</div>` : ""}
    <div><strong>Total annotations:</strong> ${journal.length}</div>
  </div>
  <h2 style="font-size:1.1rem;">Lens summary</h2>
  ${summaryRows || "<p><em>No annotations yet.</em></p>"}
  ${sectionsHtml}
</body></html>`;
  }

  function initExportFlow() {
    function gatherOpts() {
      return {
        name: document.getElementById("export-name").value.trim(),
        course: document.getElementById("export-course").value.trim(),
        includeTimestamps: document.getElementById("export-timestamps").checked,
        includeHighlights: document.getElementById("export-highlights").checked,
        includeAudio: document.getElementById("export-audio").checked,
        format: document.querySelector('input[name="export-format"]:checked').value
      };
    }

    document.getElementById("export-go-btn").addEventListener("click", () => {
      const opts = gatherOpts();
      const html = buildReportDocument(opts);
      const blob = new Blob([html], { type: "text/html" });
      const url = URL.createObjectURL(blob);

      if (opts.format === "print") {
        const win = window.open(url, "_blank");
        if (win) {
          win.addEventListener("load", () => { try { win.focus(); win.print(); } catch (e) {} });
        } else {
          announce("Your browser blocked the report window. Please allow pop-ups and try again.");
        }
      } else {
        const a = document.createElement("a");
        const safeTitle = (config.title || "reading-journal").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
        a.href = url;
        a.download = `${safeTitle}-journal-report.html`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      document.getElementById("export-modal").hidden = true;
    });
  }

  /* ============================================================
     LENSES MODAL (reader)
     ============================================================ */
  let readerLensDraft = [];
  function openLensesModal() {
    readerLensDraft = config.lenses.map(l => ({ ...l }));
    renderLensEditor(document.getElementById("lens-list-reader"), readerLensDraft);
    document.getElementById("lenses-modal").hidden = false;
  }

  /* ============================================================
     DRAWERS / MODALS wiring
     ============================================================ */
  function openDrawer() {
    document.getElementById("contents-drawer").hidden = false;
    document.getElementById("drawer-backdrop").hidden = false;
    document.getElementById("open-contents-btn").setAttribute("aria-expanded", "true");
  }
  function closeDrawer() {
    document.getElementById("contents-drawer").hidden = true;
    document.getElementById("drawer-backdrop").hidden = true;
    document.getElementById("open-contents-btn").setAttribute("aria-expanded", "false");
  }

  function initChrome() {
    document.getElementById("open-contents-btn").addEventListener("click", openDrawer);
    document.getElementById("drawer-backdrop").addEventListener("click", closeDrawer);

    document.getElementById("prev-section-btn").addEventListener("click", () => renderSection(progress.sectionIndex - 1));
    document.getElementById("next-section-btn").addEventListener("click", () => renderSection(progress.sectionIndex + 1));

    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (["INPUT", "TEXTAREA"].includes(tag)) return;
      if (document.getElementById("reader-screen").hidden) return;
      if (e.key === "ArrowRight") renderSection(progress.sectionIndex + 1);
      if (e.key === "ArrowLeft") renderSection(progress.sectionIndex - 1);
    });

    document.getElementById("font-minus").addEventListener("click", () => {
      progress.fontScale = Math.max(0.8, (progress.fontScale || 1) - 0.1);
      document.documentElement.style.setProperty("--font-scale", progress.fontScale);
      saveProgress();
    });
    document.getElementById("font-plus").addEventListener("click", () => {
      progress.fontScale = Math.min(1.6, (progress.fontScale || 1) + 0.1);
      document.documentElement.style.setProperty("--font-scale", progress.fontScale);
      saveProgress();
    });

    document.getElementById("open-journal-btn").addEventListener("click", () => {
      renderJournalModal();
      document.getElementById("journal-modal").hidden = false;
    });
    document.getElementById("journal-modal-close").addEventListener("click", () => { document.getElementById("journal-modal").hidden = true; });
    document.getElementById("delete-all-btn").addEventListener("click", () => {
      if (journal.length && window.confirm("Delete all annotations? This can't be undone.")) {
        journal = [];
        saveJournal();
        updateJournalCount();
        renderJournalModal();
        renderSection(progress.sectionIndex);
      }
    });
    document.getElementById("journal-export-btn").addEventListener("click", () => {
      document.getElementById("journal-modal").hidden = true;
      document.getElementById("export-modal").hidden = false;
    });

    document.getElementById("open-export-btn").addEventListener("click", () => { document.getElementById("export-modal").hidden = false; });
    document.getElementById("export-cancel-btn").addEventListener("click", () => { document.getElementById("export-modal").hidden = true; });
    document.getElementById("export-modal-close").addEventListener("click", () => { document.getElementById("export-modal").hidden = true; });

    document.getElementById("open-lenses-btn").addEventListener("click", openLensesModal);
    document.getElementById("lenses-modal-close").addEventListener("click", () => { document.getElementById("lenses-modal").hidden = true; });
    document.getElementById("lenses-cancel-btn").addEventListener("click", () => { document.getElementById("lenses-modal").hidden = true; });
    document.getElementById("add-lens-reader").addEventListener("click", () => {
      readerLensDraft.push({ id: uid(), name: "New lens", color: "#6B7FA6", prompt: "What do you notice here?" });
      renderLensEditor(document.getElementById("lens-list-reader"), readerLensDraft);
    });
    document.getElementById("restore-lenses-reader").addEventListener("click", () => {
      readerLensDraft = defaultLenses();
      renderLensEditor(document.getElementById("lens-list-reader"), readerLensDraft);
    });
    document.getElementById("lenses-save-btn").addEventListener("click", () => {
      const cleaned = readerLensDraft.filter(l => l.name.trim());
      if (!cleaned.length) {
        announce("Keep at least one lens so passages can still be tagged.");
        return;
      }
      config.lenses = cleaned;
      saveConfig();
      document.getElementById("lenses-modal").hidden = true;
      renderSection(progress.sectionIndex);
      announce("Lenses updated.");
    });

    document.getElementById("new-reading-btn").addEventListener("click", () => {
      if (window.confirm("Start a new reading? Your current journal will be cleared unless you've exported it.")) {
        localStorage.removeItem(K_CONFIG);
        localStorage.removeItem(K_JOURNAL);
        localStorage.removeItem(K_PROGRESS);
        window.location.reload();
      }
    });

    // Escape closes any open modal
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      ["tag-modal", "journal-modal", "export-modal", "lenses-modal"].forEach(id => {
        const el = document.getElementById(id);
        if (!el.hidden) {
          if (id === "tag-modal") closeTagModal(); else el.hidden = true;
        }
      });
      if (!document.getElementById("contents-drawer").hidden) closeDrawer();
    });
  }

  /* ============================================================
     BOOT
     ============================================================ */
  function boot() {
    loadAll();
    initSetupScreen();
    initTagModal();
    initExportFlow();
    initChrome();
    initSelectionTagging();

    if (config && config.sections && config.sections.length) {
      enterReader();
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
