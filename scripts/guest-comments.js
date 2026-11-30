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
      const response = await fetch(url, { signal:controller.signal, credentials:'omit', cache:'no-store' });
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
    current.requestId ||= crypto.randomUUID();
    const data = Object.fromEntries(new FormData(form));
    Object.assign(data, { body, request_id:current.requestId });
    current.sending = true;
    current.status = '正在提交…';
    syncForm();
    try {
      const response = await fetch(form.action, {
        method:'POST', credentials:'omit', signal:AbortSignal.timeout(10000),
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
        list.replaceChildren();
        text.setCustomValidity('');
        text.value = draft().text;
        form.elements.website.value = '';
      }
      form.elements.request_id.value = draft().requestId || crypto.randomUUID();
      syncForm();
      section.hidden = false;
      if (changed || !listController || listController.signal.aborted) void loadComments();
    }
  };
})();
