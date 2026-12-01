/* 匿名留言通过 HTTPS 提交，公开列表只显示审核通过的纯文本。 */
(function () {
  'use strict';

  const section = document.getElementById('guest-comments');
  const form = document.getElementById('guest-comment-form');
  const text = document.getElementById('guest-comment-body');
  const status = document.getElementById('guest-comment-status');
  const list = document.getElementById('guest-comment-list');
  const listStatus = document.getElementById('guest-comment-list-status');
  const reload = document.getElementById('guest-comment-reload');
  const submit = form.querySelector('[type="submit"]');
  const date = new Intl.DateTimeFormat('zh-CN', { dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Shanghai' });
  const drafts = new Map();
  let activeStall = '';
  let listController;
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    if (activeStall && entries.some(entry => entry.isIntersecting) && (!listController || listController.signal.aborted)) {
      void loadComments();
    }
  }, { root:document.getElementById('detail-dialog') }) : null;

  function draft() {
    if (!drafts.has(activeStall)) drafts.set(activeStall, { text:'', requestId:'', status:'', sending:false });
    return drafts.get(activeStall);
  }

  function syncForm() {
    const current = draft();
    status.textContent = current.status;
    submit.disabled = current.sending;
    text.readOnly = current.sending;
  }

  async function loadComments() {
    listController?.abort();
    const controller = new AbortController();
    listController = controller;
    const url = new URL(form.action);
    url.searchParams.set('stall', activeStall);
    const timeout = setTimeout(() => controller.abort(), 8000);
    listStatus.textContent = '正在读取留言…';
    try {
      // old: 留言列表与档口照片使用默认网络优先级。
      const response = await fetch(url, { signal:controller.signal, credentials:'omit', cache:'no-store', priority:'low' });
      if (!response.ok) throw new Error('load');
      const { comments } = await response.json();
      if (listController !== controller) return;
      list.replaceChildren(...comments.map(comment => {
        const item = document.createElement('li');
        item.className = 'detail-note';
        const time = document.createElement('time');
        time.className = 'quiet-label';
        const stamp = new Date(comment.createdAt);
        time.dateTime = stamp.toISOString();
        time.textContent = date.format(stamp);
        const body = document.createElement('p');
        body.textContent = comment.body;
        item.append(time, body);
        return item;
      }));
      listStatus.textContent = comments.length ? '' : '还没有公开留言。';
    } catch {
      if (listController === controller) listStatus.textContent = '暂时读不到留言，可点刷新重试。';
    } finally {
      clearTimeout(timeout);
    }
  }

  text.addEventListener('input', () => {
    text.setCustomValidity('');
    const current = draft();
    current.text = text.value;
    current.status = '';
    current.requestId = '';
    syncForm();
  });
  reload.addEventListener('click', () => void loadComments());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const current = draft();
    if (current.sending || !activeStall) return;
    const body = text.value.trim();
    if (!body) {
      text.setCustomValidity('请写一点留言内容。');
      text.reportValidity();
      return;
    }
    // old: 打开档口即生成请求编号，旧浏览器可能缺少 randomUUID。
    if (!current.requestId && typeof crypto.randomUUID !== 'function') {
      current.status = '当前浏览器环境无法发送留言，请使用 HTTPS 下的新版浏览器。';
      syncForm();
      return;
    }
    current.requestId ||= crypto.randomUUID();
    const data = Object.fromEntries(new FormData(form));
    Object.assign(data, { body, request_id:current.requestId });
    current.sending = true;
    current.status = '正在提交…';
    syncForm();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),10000);
    try {
      // old: 使用部分旧版手机浏览器不支持的 AbortSignal.timeout。
      const response = await fetch(form.action, {
        method:'POST', credentials:'omit', signal:controller.signal,
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
      });
      if (response.status === 429) {
        current.status = '留言提交较频繁，请稍后再试。';
      } else if (response.status === 202 && (await response.json()).status === 'pending') {
        current.text = '';
        current.requestId = '';
        current.status = '已提交，审核通过后会公开显示。';
        if (draft() === current) text.value = '';
      } else {
        if (response.status === 409) current.requestId = '';
        current.status = '提交未完成，留言还在输入框里，请重试。';
      }
    } catch {
      current.status = '暂时无法确认提交结果，可重试。重复请求只收一条。';
    } finally {
      clearTimeout(timer);
      current.sending = false;
      if (draft() === current) syncForm();
    }
  });

  window.FoodGuestComments = {
    open(stall) {
      if (!stall) return;
      const changed = activeStall !== stall;
      activeStall = stall;
      form.elements.stall.value = stall;
      if (changed) {
        listController?.abort();
        listController = undefined;
        list.replaceChildren();
        listStatus.textContent = '';
        text.setCustomValidity('');
        text.value = draft().text;
        form.elements.website.value = '';
      }
      // old: 在打开档口时为未发送的留言提前生成编号。
      syncForm();
      section.hidden = false;
      // old: 打开详情就发起留言请求。
      // [FIX 2026.12.01] 滚到留言区再联网，旧浏览器回退到打开详情时读取。
      if (observer) observer.observe(section);
      else if (!listController || listController.signal.aborted) void loadComments();
    },
    close() {
      observer?.unobserve(section);
      listController?.abort();
    }
  };
})();
