const markup = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>XATUer 留言审核</title>
<style>
body{font:1rem/1.6 system-ui,sans-serif;color:#263425;background:#f7f7f1;max-width:640px;margin:2rem auto;padding:0 1rem}
form{display:grid;gap:.6rem} input,button{padding:.6rem;font:inherit;border:1px solid #798471;border-radius:6px}button{cursor:pointer;background:#fff}
article{background:#fff;border:1px solid #dbe1d5;border-radius:10px;margin:1rem 0;padding:1rem}
article p{white-space:pre-wrap;overflow-wrap:anywhere} .actions{display:flex;flex-wrap:wrap;gap:.5rem}
</style>
<main><h1>档口留言审核</h1>
<form id="access"><label for="key">站主审核密钥</label><input id="key" type="password" name="key" required autocomplete="current-password">
<button type="submit">读取留言</button></form>
<p id="status" role="status"></p>
<div id="tabs" class="actions" hidden><button type="button" data-list="pending">待审核</button><button type="button" data-list="published">已公开</button></div>
<div id="list"></div></main>
<script nonce="NONCE">
const form = document.getElementById('access');
const key = document.getElementById('key');
const statusLine = document.getElementById('status');
const tabs = document.getElementById('tabs');
const list = document.getElementById('list');
const format = new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short', timeZone:'Asia/Shanghai'});
let secret = '';
let filter = 'pending';
async function call(path, init = {}) {
  const response = await fetch('/api/moderation' + path, {...init, headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'}});
  if (response.status === 401) throw new Error('密钥不正确');
  if (!response.ok) throw new Error('请求失败，请重试');
  return response.json();
}
async function load() {
  try {
    statusLine.textContent = '正在读取…';
    const { comments } = await call('?status='+filter);
    tabs.hidden = false;
    key.value = '';
    statusLine.textContent = (filter === 'pending' ? '待审核' : '已公开') + ' · ' + comments.length + ' 条（最多显示 50 条）';
    list.replaceChildren(...comments.map(comment => {
      const card = document.createElement('article');
      const meta = document.createElement('strong');
      meta.textContent = comment.stall+' · '+format.format(comment.createdAt);
      const text = document.createElement('p');
      text.textContent = comment.body;
      const actions = document.createElement('div');
      actions.className = 'actions';
      const choices = filter === 'pending' ? [['published','通过'],['hidden','驳回']] : [['hidden','撤下']];
      for (const [status,label] of choices) {
        const button = document.createElement('button');
        button.textContent = label;
        button.addEventListener('click', async () => {
          for (const control of actions.children) control.disabled = true;
          try { await call('', {method:'POST', body:JSON.stringify({id:comment.id,status})}); await load(); }
          catch (error) { statusLine.textContent = error.message; for (const control of actions.children) control.disabled = false; }
        });
        actions.append(button);
      }
      card.append(meta,text,actions);
      return card;
    }));
  } catch (error) { list.replaceChildren(); statusLine.textContent = error.message; }
}
form.addEventListener('submit', event => { event.preventDefault(); secret = key.value.trim(); filter='pending'; void load(); });
tabs.addEventListener('click', event => { if (event.target.dataset.list) { filter=event.target.dataset.list; void load(); } });
</script></html>`;

export default function moderationPage() {
  const nonce = crypto.randomUUID();
  return new Response(markup.replace('NONCE', nonce), {
    headers:{
      'Content-Type':'text/html; charset=utf-8',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'",
      'Cache-Control':'no-store',
      'X-Robots-Tag':'noindex',
      'X-Content-Type-Options':'nosniff'
    }
  });
}
