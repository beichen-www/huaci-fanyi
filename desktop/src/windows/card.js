(() => {
  const metaEl = document.getElementById('meta');
  const bodyEl = document.getElementById('body');
  const originEl = document.getElementById('origin');
  const footEl = document.getElementById('foot');
  const copyBtn = footEl.querySelector('[data-act="copy"]');

  let currentText = '';
  let copyTimer = null;

  function reportSize() {
    requestAnimationFrame(() => {
      const h = Math.ceil(document.querySelector('.wrap').getBoundingClientRect().height);
      window.hcfy.cardResize(h);
    });
  }

  function resetCopyBtn() {
    copyBtn.textContent = '复制译文';
  }

  function renderLoading() {
    currentText = '';
    metaEl.textContent = '翻译中';
    bodyEl.className = 'body loading';
    bodyEl.innerHTML = '<span class="spinner"></span><span class="txt">正在翻译…</span>';
    originEl.classList.add('hidden');
    footEl.classList.add('hidden');
    resetCopyBtn();
    reportSize();
  }

  function renderResult(p) {
    currentText = p.text || '';
    metaEl.textContent = (p.provider || '') + (p.cached ? ' · 缓存' : '');
    bodyEl.className = 'body';
    bodyEl.innerHTML = '<span class="txt"></span>';
    bodyEl.querySelector('.txt').textContent = currentText;

    const origin = p.origin || '';
    originEl.textContent = origin.length > 300 ? origin.slice(0, 300) + '…' : origin;
    originEl.classList.toggle('hidden', !origin);
    footEl.classList.remove('hidden');
    resetCopyBtn();
    reportSize();
  }

  function renderError(p) {
    currentText = '';
    metaEl.textContent = '失败';
    bodyEl.className = 'body err';
    bodyEl.innerHTML = '<span class="txt"></span>';
    bodyEl.querySelector('.txt').textContent = '出错：' + ((p && p.message) || '翻译失败');
    const origin = (p && p.origin) || '';
    if (origin) {
      originEl.textContent = origin.length > 300 ? origin.slice(0, 300) + '…' : origin;
      originEl.classList.remove('hidden');
    } else {
      originEl.classList.add('hidden');
    }
    footEl.classList.add('hidden');
    reportSize();
  }

  function speak(text) {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.slice(0, 500));
    u.lang = /[\u4e00-\u9fa5]/.test(text) ? 'zh-CN' : 'en-US';
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  }

  document.getElementById('close').addEventListener('click', () => window.hcfy.hideCard());

  footEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn');
    if (!btn || !currentText) return;
    if (btn.dataset.act === 'copy') {
      window.hcfy.copyText(currentText).then((ok) => {
        if (!ok) return;
        copyBtn.textContent = '已复制 ✓';
        clearTimeout(copyTimer);
        copyTimer = setTimeout(resetCopyBtn, 1200);
      });
    } else if (btn.dataset.act === 'speak') {
      speak(currentText);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') window.hcfy.hideCard();
  });

  window.hcfy.onCardState(({ state, payload }) => {
    if (state === 'loading') renderLoading();
    else if (state === 'result') renderResult(payload || {});
    else if (state === 'error') renderError(payload || {});
  });

  reportSize();
})();
