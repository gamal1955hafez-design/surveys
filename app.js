/* ============================================================
   منصة الاستبيانات الإلكترونية — وحدة ضمان الجودة
   واجهة تعمل على GitHub Pages مع قاعدة بيانات Supabase
   ============================================================ */
(function () {
  'use strict';

  var SB_URL = 'https://qsaygcxbxpznyylhmdou.supabase.co';
  var SB_KEY = 'sb_publishable_6VuUvs-uAh1dORIwG9-5zg_hvZiLcgw';
  var SESSION_KEY = 'sv_session_v1';

  var ROLES = {
    super: { label: 'مدير وحدة الاستبيانات', cls: 'role-super' },
    quality: { label: 'مدير الجودة', cls: 'role-quality' },
    standard: { label: 'رئيس معيار', cls: 'role-standard' }
  };
  var Q_TYPES = [
    { v: 'scale', t: 'مقياس 1 - 5' },
    { v: 'choice', t: 'اختيار من متعدد' },
    { v: 'yesno', t: 'نعم / لا' },
    { v: 'text', t: 'إجابة نصية' }
  ];
  var SCALE_LABELS = ['لا أوافق بشدة', 'لا أوافق', 'محايد', 'أوافق', 'أوافق بشدة'];
  var SCALE_LABELS_3 = ['لا أوافق', 'محايد', 'أوافق'];
  function qMax(q) { return (q && Number(q.scale) === 3) ? 3 : 5; }
  function qLabels(q) { return qMax(q) === 3 ? SCALE_LABELS_3 : SCALE_LABELS; }
  function sMax(qs) {
    var m = 5;
    (qs || []).forEach(function (q) { if (q.type === 'scale' && qMax(q) === 3) m = 3; });
    return m;
  }
  var STATUS_LABEL = { draft: 'مسودة', live: 'منشور', closed: 'مغلق' };

  /* ---------------- utilities ---------------- */
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function qid() { return 'q' + Math.random().toString(36).slice(2, 8); }
  function fmt(n, d) { return (Math.round(Number(n) * Math.pow(10, d || 2)) / Math.pow(10, d || 2)).toFixed(d || 2); }
  function fmtDate(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }); }
    catch (e) { return iso; }
  }
  function app() { return document.getElementById('app'); }
  function roleLabel(r) { return (ROLES[r] || {}).label || r; }
  function roleCls(r) { return (ROLES[r] || {}).cls || ''; }
  function toast(msg, kind) {
    var box = document.getElementById('toast');
    if (!box) return;
    box.className = 'alert ' + (kind === 'ok' ? 'ok' : '');
    box.textContent = msg;
    box.style.display = 'block';
    setTimeout(function () { box.style.display = 'none'; }, 4000);
  }

  /* ---------------- session & API ---------------- */
  var session = null;
  try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { session = null; }
  var staff = null;
  var cache = { standards: [] };

  function jwtClaim(name) {
    try {
      var p = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      var bin = atob(p);
      var json = decodeURIComponent(bin.split('').map(function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      var d = JSON.parse(json);
      return d && d[name] ? d[name] : null;
    } catch (e) { return null; }
  }
  function jwtSub() { return jwtClaim('sub'); }

  function setSession(s) {
    session = s;
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) { /* ignore */ }
  }

  async function token() {
    if (!session) return null;
    if (session.expires_at && Date.now() < session.expires_at - 30000) return session.access_token;
    try {
      var res = await fetch(SB_URL + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session.refresh_token })
      });
      if (!res.ok) { setSession(null); return null; }
      var d = await res.json();
      session.access_token = d.access_token;
      session.refresh_token = d.refresh_token;
      session.expires_at = Date.now() + ((d.expires_in || 3600) * 1000);
      setSession(session);
      return session.access_token;
    } catch (e) { setSession(null); return null; }
  }

  async function rest(path, opts) {
    opts = opts || {};
    var headers = { apikey: SB_KEY, 'Content-Type': 'application/json' };
    if (opts.prefer) headers.Prefer = opts.prefer;
    if (!opts.anon) {
      var t = await token();
      if (t) headers.Authorization = 'Bearer ' + t;
    }
    var ctrl = null, timer = null;
    if (typeof AbortController !== 'undefined') {
      ctrl = new AbortController();
      timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, 30000);
    }
    var res;
    try {
      res = await fetch(SB_URL + '/rest/v1/' + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: ctrl ? ctrl.signal : undefined
      });
    } catch (err) {
      if (timer) clearTimeout(timer);
      throw new Error('تعذر الاتصال بالسيرفر — راجع الإنترنت وجرّب تاني');
    }
    if (timer) clearTimeout(timer);
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!res.ok) {
      var msg = (data && (data.message || data.error_description || data.hint)) || ('خطأ ' + res.status);
      throw new Error(msg);
    }
    return data;
  }

  async function login(username, password) {
    var email = await rest('rpc/sv_login_email', { method: 'POST', body: { p_username: username }, anon: true });
    if (!email) throw new Error('اسم المستخدم غير موجود');
    var res = await fetch(SB_URL + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    });
    var d = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error('كلمة المرور غير صحيحة');
    setSession({
      access_token: d.access_token,
      refresh_token: d.refresh_token,
      expires_at: Date.now() + ((d.expires_in || 3600) * 1000)
    });
    var rows = await rest('sv_staff?select=id,username,display_name,role,standard_id&id=eq.' + d.user.id);
    if (!rows || !rows.length) { setSession(null); throw new Error('الحساب غير مربوط بفريق وحدة الاستبيانات'); }
    staff = rows[0];
    return staff;
  }

  async function logout() {
    try {
      var t = await token();
      if (t) {
        await fetch(SB_URL + '/auth/v1/logout', {
          method: 'POST', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + t }
        });
      }
    } catch (e) { /* ignore */ }
    setSession(null); staff = null; location.hash = '/login';
  }

  async function changePassword(current, next) {
    var email = jwtClaim('email');
    if (!email) throw new Error('تعذر قراءة بيانات الحساب');
    var r = await fetch(SB_URL + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: current })
    });
    if (!r.ok) throw new Error('كلمة المرور الحالية غير صحيحة');
    var d = await r.json();
    var r2 = await fetch(SB_URL + '/auth/v1/user', {
      method: 'PUT',
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + d.access_token },
      body: JSON.stringify({ password: next })
    });
    if (!r2.ok) {
      var e = await r2.json().catch(function () { return {}; });
      throw new Error(e.msg || e.message || e.error_description || 'تعذر تغيير كلمة المرور');
    }
    setSession({
      access_token: d.access_token,
      refresh_token: d.refresh_token,
      expires_at: Date.now() + ((d.expires_in || 3600) * 1000)
    });
  }

  /* ---------------- shared bits ---------------- */
  function loading(txt) {
    app().innerHTML = '<div class="loading-page">' + esc(txt || 'جارٍ التحميل…') + '</div>';
  }

  function topbar() {
    var name = staff ? (staff.display_name || staff.username) : '';
    return '' +
      '<header class="topbar"><div class="topbar-inner">' +
        '<div class="brand">' +
          '<div class="brand-mark"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3.5h6a1 1 0 0 1 1 1V6H8V4.5a1 1 0 0 1 1-1z"/><path d="M8 5H6.5A2.5 2.5 0 0 0 4 7.5v11A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 17.5 5H16"/><path d="m8.6 13.6 2.4 2.4 4.4-4.6"/></svg></div>' +
          '<div class="brand-text">' +
            '<div class="brand-title">وحدة الاستبيانات الإلكترونية</div>' +
            '<div class="brand-sub">كلية علوم الرياضة – جامعة طنطا</div>' +
          '</div>' +
        '</div>' +
        (staff ? '<div class="userbox">' +
          '<span class="user-name">' + esc(name) + '</span>' +
          '<span class="badge ' + roleCls(staff.role) + '">' + esc(roleLabel(staff.role)) + '</span>' +
          '<a class="btn sm ghost" href="#/account">كلمة المرور</a>' +
          '<button class="btn sm ghost" id="btn-logout">خروج</button>' +
        '</div>' : '') +
      '</div></header>';
  }

  function nav(active) {
    var items = [
      { k: 'dashboard', h: '#/', t: 'لوحة التحكم' },
      { k: 'surveys', h: '#/surveys', t: 'الاستبيانات' }
    ];
    if (staff && staff.role === 'super') {
      items.push({ k: 'standards', h: '#/standards', t: 'المعايير' });
      items.push({ k: 'staff', h: '#/staff', t: 'فريق العمل' });
    } else {
      items.push({ k: 'standards', h: '#/standards', t: 'المعايير' });
    }
    return '<nav class="nav"><div class="nav-inner">' +
      items.map(function (i) {
        return '<a href="' + i.h + '" class="' + (i.k === active ? 'active' : '') + '">' + esc(i.t) + '</a>';
      }).join('') + '</div></nav>';
  }

  function shell(active, inner) {
    app().innerHTML = topbar() + nav(active) + '<div class="wrap"><div id="toast" class="alert" style="display:none"></div>' + inner + '</div>';
    var b = document.getElementById('btn-logout');
    if (b) b.onclick = function () { logout(); };
  }

  function copyText(txt, okMsg) {
    function done() { toast(okMsg || 'تم النسخ', 'ok'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, function () { window.prompt('انسخ الرابط:', txt); });
    } else {
      window.prompt('انسخ الرابط:', txt);
    }
  }

  function surveyLink(id) {
    return location.origin + location.pathname + '#/s/' + id;
  }

  /* ---------------- login view ---------------- */
  function renderLogin(msg) {
    app().innerHTML = '' +
      '<div class="login-wrap"><div class="login-card">' +
        '<div class="login-head">' +
          '<div class="brand-mark"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3.5h6a1 1 0 0 1 1 1V6H8V4.5a1 1 0 0 1 1-1z"/><path d="M8 5H6.5A2.5 2.5 0 0 0 4 7.5v11A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 17.5 5H16"/><path d="m8.6 13.6 2.4 2.4 4.4-4.6"/></svg></div>' +
          '<h1>وحدة الاستبيانات الإلكترونية</h1>' +
          '<p>كلية علوم الرياضة – جامعة طنطا<br>مدير الوحدة: أ.د إيمان جمال حافظ</p>' +
        '</div>' +
        '<div id="login-err" class="alert" style="display:none"></div>' +
        '<form id="login-form">' +
          '<label class="field"><span class="lbl">اسم المستخدم</span>' +
            '<input type="text" id="lg-user" autocomplete="username" placeholder="مثال: eman" required></label>' +
          '<label class="field"><span class="lbl">كلمة المرور</span>' +
            '<input type="password" id="lg-pass" autocomplete="current-password" required></label>' +
          '<button class="btn gold block" type="submit" id="lg-btn">دخول</button>' +
        '</form>' +
        '<p class="hint" style="margin-top:16px;text-align:center">' +
          'الدخول مخصص لفريق وحدة ضمان الجودة. للمشاركة في استبيان لا تحتاج إلى حساب.' +
        '</p>' +
      '</div></div>';

    var err = document.getElementById('login-err');
    if (msg) { err.textContent = msg; err.style.display = 'block'; }

    document.getElementById('login-form').onsubmit = async function (ev) {
      ev.preventDefault();
      var btn = document.getElementById('lg-btn');
      var u = document.getElementById('lg-user').value.trim();
      var p = document.getElementById('lg-pass').value;
      err.style.display = 'none';
      btn.disabled = true; btn.textContent = 'جارٍ الدخول…';
      try {
        await login(u, p);
        location.hash = '/';
      } catch (e) {
        err.textContent = e.message || 'تعذر الدخول';
        err.style.display = 'block';
        btn.disabled = false; btn.textContent = 'دخول';
      }
    };
  }

  /* ---------------- dashboard ---------------- */
  async function fetchSurveys() {
    return await rest('sv_surveys?select=id,title,status,standard_id,updated_at,created_at,questions,' +
      'sv_standards(name,code),sv_responses(count)&order=updated_at.desc');
  }

  async function renderDashboard() {
    loading();
    var surveys, standards;
    try {
      surveys = await fetchSurveys();
      standards = await rest('sv_standards?select=id,code,name&order=sort_order.asc');
      cache.standards = standards || [];
    } catch (e) {
      shell('dashboard', '<div class="card"><p class="alert">تعذر تحميل البيانات: ' + esc(e.message) + '</p></div>');
      return;
    }
    var totalResp = surveys.reduce(function (a, s) {
      var c = (s.sv_responses && s.sv_responses[0] && s.sv_responses[0].count) || 0;
      return a + c;
    }, 0);
    var liveCount = surveys.filter(function (s) { return s.status === 'live'; }).length;

    var kpis = '' +
      '<div class="grid cols-4">' +
        kpi('الاستبيانات', surveys.length, 'في نطاق صلاحيتك') +
        kpi('المنشورة', liveCount, 'متاحة للمشاركين الآن') +
        kpi('إجمالي الاستجابات', totalResp, 'على كل الاستبيانات') +
        kpi('المعايير', staff.role === 'standard' ? 1 : standards.length, staff.role === 'standard' ? 'المعيار المسؤول عنه' : 'يمكن إضافة المزيد') +
      '</div>';

    var rows = surveys.map(function (s) {
      var c = (s.sv_responses && s.sv_responses[0] && s.sv_responses[0].count) || 0;
      var std = s.sv_standards ? (s.sv_standards.code + ' — ' + s.sv_standards.name) : '—';
      return '<tr>' +
        '<td data-label="الاستبيان"><div class="cell-title">' + esc(s.title) + '</div>' +
          '<div class="cell-sub">' + esc(std) + '</div></td>' +
        '<td data-label="الحالة"><span class="pill ' + esc(s.status) + '">' + esc(STATUS_LABEL[s.status] || s.status) + '</span></td>' +
        '<td data-label="الأسئلة">' + ((s.questions || []).length) + '</td>' +
        '<td data-label="الاستجابات">' + c + '</td>' +
        '<td data-label="آخر تحديث">' + esc(fmtDate(s.updated_at)) + '</td>' +
        '<td data-label="إجراءات"><div class="btn-row">' +
          '<a class="btn sm" href="#/survey/' + s.id + '">النتائج والتحليل</a>' +
          '<a class="btn sm ghost" href="#/survey/' + s.id + '/edit">تعديل</a>' +
          (s.status === 'live' ? '<button class="btn sm ghost" data-copy="' + s.id + '">رابط المشاركة</button>' : '') +
        '</div></td>' +
      '</tr>';
    }).join('');

    var body = '' +
      '<div class="page-head">' +
        '<div><h1>أهلاً، ' + esc(staff.display_name || staff.username) + '</h1>' +
        '<div class="sub">' + esc(roleLabel(staff.role)) +
          (staff.role === 'standard' && cache.standards.length ? ' — ' + esc(standardName(staff.standard_id)) : '') +
        '</div></div>' +
        '<a class="btn gold" href="#/new">+ استبيان جديد</a>' +
      '</div>' +
      kpis +
      '<div class="card">' +
        '<h2>الاستبيانات</h2>' +
        (surveys.length ? '<div class="table-wrap"><table class="data"><thead><tr>' +
          '<th>الاستبيان</th><th>الحالة</th><th>الأسئلة</th><th>الاستجابات</th><th>آخر تحديث</th><th>إجراءات</th>' +
          '</tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<div class="empty"><h3>لا توجد استبيانات بعد</h3><p>ابدأ بإنشاء استبيان جديد وحدد المعيار التابع له.</p><a class="btn gold" href="#/new">+ استبيان جديد</a></div>') +
      '</div>';

    shell('dashboard', body);
    Array.prototype.forEach.call(document.querySelectorAll('[data-copy]'), function (b) {
      b.onclick = function () { copyText(surveyLink(b.getAttribute('data-copy')), 'تم نسخ رابط المشاركة'); };
    });
  }

  function kpi(label, value, note) {
    return '<div class="card tight kpi"><div class="kpi-label">' + esc(label) + '</div>' +
      '<div class="kpi-value">' + esc(value) + '</div><div class="kpi-note">' + esc(note) + '</div></div>';
  }

  function standardName(id) {
    var s = (cache.standards || []).filter(function (x) { return x.id === id; })[0];
    return s ? s.name : '';
  }

  /* ---------------- surveys list ---------------- */
  async function renderSurveys() { return renderDashboard(); }

  /* ---------------- survey editor ---------------- */
  var editorQs = [];
  var editorMeta = null;

  async function renderEditor(id) {
    loading();
    var survey = null;
    try {
      cache.standards = await rest('sv_standards?select=id,code,name&order=sort_order.asc') || [];
      if (id) {
        var rows = await rest('sv_surveys?select=*&id=eq.' + id);
        if (!rows || !rows.length) throw new Error('الاستبيان غير موجود أو خارج صلاحيتك');
        survey = rows[0];
      }
    } catch (e) {
      shell('surveys', '<div class="card"><p class="alert">' + esc(e.message) + '</p></div>');
      return;
    }
    if (!cache.standards.length) {
      shell('surveys', '<div class="card"><p class="alert">لا توجد معايير بعد. أضف معياراً أولاً من صفحة «المعايير».</p><a class="btn" href="#/standards">إدارة المعايير</a></div>');
      return;
    }
    editorQs = survey && Array.isArray(survey.questions) ? JSON.parse(JSON.stringify(survey.questions)) : [];
    editorMeta = survey || { id: null, title: '', description: '', status: 'draft', standard_id: staff.standard_id || cache.standards[0].id };

    var stdOpts = cache.standards.map(function (s) {
      return '<option value="' + s.id + '"' + (editorMeta.standard_id === s.id ? ' selected' : '') + '>' +
        esc(s.code + ' — ' + s.name) + '</option>';
    }).join('');
    var lockStd = staff.role === 'standard';

    var body = '' +
      '<div class="page-head"><div><h1>' + (id ? 'تعديل الاستبيان' : 'استبيان جديد') + '</h1>' +
      '<div class="sub">اكتب الأسئلة أو استوردها من قائمة جاهزة، ثم انشر الاستبيان ليصبح متاحاً للمشاركين.</div></div>' +
      '<div class="btn-row"><button class="btn gold" id="btn-save-top">حفظ الاستبيان</button>' +
      '<a class="btn ghost" href="#/">رجوع</a></div></div>' +
      '<div class="card">' +
        '<div class="grid cols-2">' +
          '<label class="field"><span class="lbl">عنوان الاستبيان *</span>' +
            '<input type="text" id="sv-title" value="' + esc(editorMeta.title) + '" placeholder="مثال: استبيان تقييم المعيار الأول"></label>' +
          '<label class="field"><span class="lbl">المعيار *</span>' +
            '<select id="sv-standard"' + (lockStd ? ' disabled' : '') + '>' + stdOpts + '</select>' +
            (lockStd ? '<div class="hint">رئيس المعيار يرفع استبيانات معياره فقط.</div>' : '') + '</label>' +
        '</div>' +
        '<label class="field"><span class="lbl">وصف مختصر</span>' +
          '<textarea id="sv-desc" placeholder="جملة تعريفية تظهر للمشارك أعلى الاستبيان">' + esc(editorMeta.description || '') + '</textarea></label>' +
        '<label class="field" style="max-width:260px"><span class="lbl">حالة الاستبيان</span>' +
          '<select id="sv-status">' +
            '<option value="draft"' + (editorMeta.status === 'draft' ? ' selected' : '') + '>مسودة (غير متاح للمشاركة)</option>' +
            '<option value="live"' + (editorMeta.status === 'live' ? ' selected' : '') + '>منشور (متاح للمشاركة)</option>' +
            '<option value="closed"' + (editorMeta.status === 'closed' ? ' selected' : '') + '>مغلق</option>' +
          '</select></label>' +
      '</div>' +
      '<div class="card">' +
        '<div class="page-head" style="margin-bottom:12px"><h2 style="margin:0">أسئلة الاستبيان</h2>' +
          '<div class="btn-row">' +
            '<button class="btn sm ghost" id="btn-import">لصق الأسئلة كنص</button>' +
            '<button class="btn sm ghost" id="btn-import-json">استيراد JSON</button>' +
            '<button class="btn sm" id="btn-add-q">+ إضافة سؤال</button>' +
          '</div></div>' +
        '<div id="q-list"></div>' +
        '<div id="paste-box" style="display:none;margin-top:14px">' +
          '<label class="field"><span class="lbl">الصق كل الأسئلة هنا — سؤال في سطر، أو مرقّمة، أو فقرات</span>' +
          '<textarea id="paste-text" style="min-height:170px;font-size:.95rem" placeholder="' + PASTE_HINT + '"></textarea></label>' +
          '<div class="grid cols-2">' +
            '<label class="field"><span class="lbl">نوع المقياس للاستبيان</span><select id="paste-scale">' +
              '<option value="5">خماسي: أوافق بشدة / أوافق / محايد / لا أوافق / لا أوافق بشدة</option>' +
              '<option value="3">ثلاثي: أوافق / محايد / لا أوافق</option>' +
            '</select></label>' +
            '<label class="field"><span class="lbl">المحور الافتراضي (اختياري)</span>' +
              '<input type="text" id="paste-axis" placeholder="مثال: التخطيط الاستراتيجي"></label>' +
          '</div>' +
          '<div class="btn-row"><button class="btn sm" id="btn-paste-parse">تحليل الأسئلة</button>' +
          '<button class="btn sm ghost" id="btn-paste-cancel">إلغاء</button></div>' +
          '<div class="hint">لو الخيارات مكتوبة في سطور تبدأ بشرطة «- خيار» هيتحول السؤال لاختيار من متعدد تلقائياً.</div>' +
          '<div id="paste-preview"></div>' +
          '<div class="btn-row" id="paste-actions" style="display:none">' +
            '<button class="btn sm gold" id="btn-paste-go">إضافة الأسئلة للاستبيان</button>' +
            '<span class="hint" id="paste-count"></span></div>' +
        '</div>' +
        '<div id="import-box" style="display:none;margin-top:10px">' +
          '<label class="field"><span class="lbl">استيراد JSON (للمتقدمين)</span>' +
          '<textarea id="import-json" class="mono" placeholder=\'[{"type":"scale","axis":"محور 1","text":"نص السؤال"}]\'></textarea></label>' +
          '<div class="btn-row"><button class="btn sm ghost" id="btn-import-go">استيراد</button>' +
          '<button class="btn sm ghost" id="btn-import-cancel">إلغاء</button></div>' +
          '<div class="hint">النوع: scale أو choice أو yesno أو text. للاختيار من متعدد أضف "options": ["أ","ب"].</div>' +
        '</div>' +
      '</div>' +
      '<div class="btn-row" style="position:sticky;bottom:12px;background:var(--bg);padding:10px 0">' +
        '<button class="btn gold" id="btn-save">حفظ الاستبيان</button>' +
        (id ? '<button class="btn ghost" id="btn-print-form">طباعة الاستبيان</button>' : '') +
        (id ? '<button class="btn ghost" id="btn-pdf-form">تحميل PDF للاستبيان</button>' : '') +
        (id ? '<button class="btn ghost" id="btn-word-form">تحميل Word للاستبيان</button>' : '') +
        (id ? '<a class="btn ghost" href="#/survey/' + id + '">النتائج والتحليل</a>' : '') +
        (id ? '<button class="btn danger" id="btn-del">حذف الاستبيان</button>' : '') +
      '</div>' +
      '<div id="save-msg" class="alert" style="display:none"></div>';

    shell('surveys', body);
    drawQuestions();

    document.getElementById('btn-add-q').onclick = function () {
      editorQs.push({ id: qid(), type: 'scale', axis: editorQs.length ? (editorQs[editorQs.length - 1].axis || '') : '', text: '', required: true });
      drawQuestions();
    };
    var pasteBox = document.getElementById('paste-box');
    var jsonBox = document.getElementById('import-box');
    function toggleBox(box) {
      var show = !box.style.display || box.style.display === 'none';
      pasteBox.style.display = 'none';
      jsonBox.style.display = 'none';
      if (show) box.style.display = 'block';
    }
    document.getElementById('btn-import').onclick = function () { toggleBox(pasteBox); };
    document.getElementById('btn-import-json').onclick = function () { toggleBox(jsonBox); };
    document.getElementById('btn-paste-cancel').onclick = function () {
      pasteBox.style.display = 'none';
      pastePreview = [];
      document.getElementById('paste-preview').innerHTML = '';
      document.getElementById('paste-actions').style.display = 'none';
    };
    document.getElementById('btn-paste-parse').onclick = function () {
      var txt = document.getElementById('paste-text').value;
      if (!txt.trim()) { toast('الصق الأسئلة الأول'); return; }
      var parsed = parseQuestionsText(txt, document.getElementById('paste-axis').value.trim());
      pastePreview = parsed.items || [];
      if (parsed.title) {
        var tt = document.getElementById('sv-title');
        if (tt && !tt.value.trim()) tt.value = parsed.title;
      }
      if (parsed.description) {
        var dd = document.getElementById('sv-desc');
        if (dd && !dd.value.trim()) dd.value = parsed.description;
      }
      if (!pastePreview.length) { toast('لم يتم التعرف على أسئلة في النص'); }
      drawPastePreview();
    };
    document.getElementById('paste-scale').onchange = function () { if (pastePreview.length) drawPastePreview(); };
    document.getElementById('btn-paste-go').onclick = function () {
      if (!pastePreview.length) { toast('مفيش أسئلة جاهزة'); return; }
      var added = applyParsed({ items: pastePreview });
      pastePreview = [];
      document.getElementById('paste-preview').innerHTML = '';
      document.getElementById('paste-actions').style.display = 'none';
      document.getElementById('paste-text').value = '';
      pasteBox.style.display = 'none';
      drawQuestions();
      toast('تمت إضافة ' + added + ' سؤالاً', 'ok');
    };
    document.getElementById('btn-import-go').onclick = function () {
      try {
        var arr = JSON.parse(document.getElementById('import-json').value);
        if (!Array.isArray(arr)) throw new Error('الصيغة يجب أن تكون مصفوفة');
        arr.forEach(function (q) {
          editorQs.push({
            id: qid(),
            type: Q_TYPES.some(function (t) { return t.v === q.type; }) ? q.type : 'scale',
            axis: q.axis || '',
            text: q.text || '',
            options: Array.isArray(q.options) ? q.options : undefined,
            required: q.required !== false
          });
        });
        document.getElementById('import-box').style.display = 'none';
        document.getElementById('import-json').value = '';
        drawQuestions();
        toast('تم استيراد ' + arr.length + ' سؤالاً', 'ok');
      } catch (e) {
        toast('تعذر الاستيراد: ' + e.message);
      }
    };
    document.getElementById('btn-save').onclick = saveSurvey;
    var saveTop = document.getElementById('btn-save-top');
    if (saveTop) saveTop.onclick = saveSurvey;
    var pform = document.getElementById('btn-print-form');
    if (pform) pform.onclick = function () { printDoc(surveyFormHtml(currentFormSurvey(), currentStdName())); };
    var dform = document.getElementById('btn-pdf-form');
    if (dform) dform.onclick = function () {
      downloadPdf(surveyFormHtml(currentFormSurvey(), currentStdName()), safeName(currentFormSurvey().title) + ' - الاستبيان.pdf');
    };
    var wform = document.getElementById('btn-word-form');
    if (wform) wform.onclick = function () {
      wform.disabled = true;
      var p = downloadSurveyWord(currentFormSurvey(), currentStdName());
      if (p && p.then) {
        p.then(function () { wform.disabled = false; },
               function (e) { wform.disabled = false; toast('تعذر إنشاء ملف Word: ' + (e && e.message ? e.message : e)); });
      } else { wform.disabled = false; }
    };
    var del = document.getElementById('btn-del');
    if (del) del.onclick = deleteSurvey;
  }

  var PASTE_HINT = 'مثال:\n1. توجد بالمؤسسة خطة استراتيجية معلنة ومتاحة لجميع العاملين.\n2. تُبنى الخطة الاستراتيجية على تحليل واقع المؤسسة واحتياجات أصحاب المصلحة.\n3. ما أكثر ما يحتاج إلى تطوير في المعيار؟\n- التخطيط الاستراتيجي\n- المتابعة والتقييم\n- التوثيق والأدلة';

  var pastePreview = [];

  var META_LINE = [
    /^وحدة الاستبيانات/, /^كلية علوم الرياضة/, /^جامعة طنطا/,
    /^STD-\s*\d+/, /^\d+\s*سؤال/, /^استبيان\s+—/, /^وحدة الاستبيانات الإلكترونية\s+—/
  ];
  function isMetaLine(l) {
    return META_LINE.some(function (r) { return r.test(l); });
  }
  function isScaleRow(l) {
    if (!/[☐□◻◼]/.test(l)) return false;
    if (!/[١٢٣٤٥1-5]/.test(l)) return false;
    return /(أوافق|موافق|محايد)/.test(l);
  }
  function looksLikeAxis(l) {
    var t = String(l || '').trim();
    if (!t || t.length > 42) return false;
    if (/[؟?!]/.test(t)) return false;
    if (/[.:;،]$/.test(t)) return false;
    if (/[:：—–]/.test(t)) return false;
    if (/^(سؤال|ملاحظة|السؤال)\b/.test(t)) return false;
    return true;
  }

  function parseQuestionsText(txt, axisDefault) {
    var raw = String(txt || '').replace(/\r/g, '').split('\n');
    var tokens = [];
    var lastQ = null;
    var startedQ = false;

    function clean(x) {
      return String(x || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
    }

    var hasNumbered = raw.some(function (l0) {
      return /^\d{1,3}\s*[.)\-–]\s+\S/.test(clean(l0));
    });

    raw.forEach(function (line0) {
      var line = clean(line0);
      if (!line) return;
      if (isMetaLine(line)) return;

      var mAxis = /^(?:#|محور\s*[:：])\s*(.+)$/.exec(line);
      if (mAxis) {
        tokens.push({ t: 'axis', text: clean(mAxis[1]) });
        lastQ = null;
        return;
      }

      if (isScaleRow(line)) { if (lastQ) lastQ.scaleRow = true; return; }

      var mOpt = /^[☐□◻◼▪•●○]\s*(.+)$/.exec(line) || /^[-–—*]\s+(.+)$/.exec(line);
      if (mOpt) {
        var opt = clean(mOpt[1]).replace(/^[☐□◻◼▪•●○]\s*/, '');
        if (opt && lastQ && opt.length <= 90) { lastQ.options.push(opt); return; }
      }

      var mNum = /^(\d{1,3})\s*[.)\-–]\s*(.+)$/.exec(line);
      if (mNum) {
        var body = clean(mNum[2]);
        var optional = false;
        if (/\(?\s*اختياري\s*\)?/.test(body)) {
          optional = true;
          body = clean(body.replace(/\(?\s*اختياري\s*\)?/g, ''));
        }
        body = clean(body.replace(/\(\s*لا أوافق بشدة[\s\S]*?\)\s*$/, ''));
        var q = { text: body, options: [], required: !optional, scaleRow: false };
        tokens.push({ t: 'q', q: q });
        lastQ = q;
        startedQ = true;
        return;
      }

      if (looksLikeAxis(line) && (!lastQ || /[.؟!:]$/.test(lastQ.text) || lastQ.options.length)) {
        tokens.push({ t: 'axis', text: line });
        lastQ = null;
        return;
      }

      if (!startedQ && hasNumbered) {
        tokens.push({ t: 'pre', text: line });
        return;
      }
      if (lastQ && !/[.؟!:]$/.test(lastQ.text)) { lastQ.text = clean(lastQ.text + ' ' + line); return; }
      var nq = { text: line, options: [], required: true, scaleRow: false };
      tokens.push({ t: 'q', q: nq });
      lastQ = nq;
      startedQ = true;
    });

    var items = [], axis = (axisDefault || '').trim(), pre = [];
    tokens.forEach(function (tk) {
      if (tk.t === 'axis') { axis = tk.text; return; }
      if (tk.t === 'pre') { pre.push(tk.text); return; }
      var q = tk.q;
      var text = clean(q.text);
      if (!text) return;
      var type = 'scale';
      if (q.options.length >= 2) type = 'choice';
      else if (!q.required) type = 'text';
      else if (/(مقترحات|ملاحظات|اذكر|اكتب|برأيك|اقترح)/.test(text) && q.options.length === 0) type = 'text';
      items.push({
        text: text,
        type: type,
        axis: axis || 'عام',
        options: type === 'choice' ? q.options : [],
        required: q.required !== false
      });
    });

    var meta = { title: '', description: '' };
    pre.forEach(function (line) {
      if (!meta.title) { meta.title = line; return; }
      if (!meta.description && /[.]$/.test(line) && line.length > 30) { meta.description = line; return; }
    });

    return { items: items, title: meta.title, description: meta.description };
  }

  function applyParsed(p) {
    var sc = Number((document.getElementById('paste-scale') || {}).value) === 3 ? 3 : 5;
    var added = 0;
    (p.items || []).forEach(function (q) {
      if (!q.text || !q.text.trim()) return;
      editorQs.push({
        id: qid(),
        type: q.type,
        axis: (q.axis || '').trim() || 'عام',
        text: q.text.trim(),
        options: q.type === 'choice' ? (q.options || []) : undefined,
        scale: q.type === 'scale' ? sc : undefined,
        required: q.required !== false
      });
      added++;
    });
    var t = document.getElementById('sv-title');
    var d = document.getElementById('sv-desc');
    if (t && !t.value.trim() && p.title) t.value = p.title;
    if (d && !d.value.trim() && p.description) d.value = p.description;
    return added;
  }

  function drawPastePreview() {
    var host = document.getElementById('paste-preview');
    var actions = document.getElementById('paste-actions');
    if (!host) return;
    if (!pastePreview.length) {
      host.innerHTML = '<div class="hint">مفيش أسئلة — الصق النص واضغط «تحليل الأسئلة».</div>';
      if (actions) actions.style.display = 'none';
      return;
    }
    var sc = Number((document.getElementById('paste-scale') || {}).value) === 3 ? 3 : 5;
    var labs = (sc === 3 ? SCALE_LABELS_3 : SCALE_LABELS).slice().reverse();
    var chips = labs.map(function (l) { return '<span class="tag">' + esc(l) + '</span>'; }).join(' ');
    host.innerHTML = '<div class="hint" style="margin:12px 0 8px">الأسئلة اللي اتفصلت (' + pastePreview.length + ') — عدّل أو امسح قبل الإضافة:</div>' +
      pastePreview.map(function (q, i) {
        var typeOpts = [['scale', 'مقياس 1-' + sc], ['choice', 'اختيار من متعدد'], ['yesno', 'نعم / لا'], ['text', 'إجابة نصية']].map(function (t) {
          return '<option value="' + t[0] + '"' + (q.type === t[0] ? ' selected' : '') + '>' + t[1] + '</option>';
        }).join('');
        return '<div class="q-card" data-pi="' + i + '">' +
          '<div class="q-head"><div class="q-num">' + (i + 1) + '</div>' +
            '<div class="q-tools"><button class="icon-btn" data-pdel="1" title="حذف">✕</button></div></div>' +
          '<div class="q-grid">' +
            '<label class="field full" style="margin-bottom:0"><span class="lbl">نص السؤال</span>' +
              '<input type="text" data-pf="text" value="' + esc(q.text) + '"></label>' +
            '<label class="field" style="margin-bottom:0"><span class="lbl">المحور</span>' +
              '<input type="text" data-pf="axis" value="' + esc(q.axis || '') + '"></label>' +
            '<label class="field" style="margin-bottom:0"><span class="lbl">النوع</span>' +
              '<select data-pf="type">' + typeOpts + '</select></label>' +
            (q.type === 'choice' ?
              '<label class="field full" style="margin-bottom:0"><span class="lbl">الخيارات (كل خيار في سطر)</span>' +
                '<textarea data-pf="options">' + esc((q.options || []).join('\n')) + '</textarea></label>' : '') +
            (q.type === 'scale' ? '<div class="hint full">الخيارات: ' + chips + '</div>' : '') +
          '</div></div>';
      }).join('');
    if (actions) {
      actions.style.display = 'flex';
      document.getElementById('paste-count').textContent = pastePreview.length + ' سؤال جاهز للإضافة';
    }
    Array.prototype.forEach.call(host.querySelectorAll('[data-pi]'), function (card) {
      var i = Number(card.getAttribute('data-pi'));
      Array.prototype.forEach.call(card.querySelectorAll('[data-pf]'), function (inp) {
        var f = inp.getAttribute('data-pf');
        var handler = function () {
          if (f === 'options') pastePreview[i].options = inp.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
          else pastePreview[i][f] = inp.value;
          if (f === 'type') drawPastePreview();
        };
        inp.addEventListener('change', handler);
        if (f !== 'type') inp.addEventListener('input', handler);
      });
      var db = card.querySelector('[data-pdel]');
      if (db) db.onclick = function () { pastePreview.splice(i, 1); drawPastePreview(); };
    });
  }

  function drawQuestions() {
    var host = document.getElementById('q-list');
    if (!host) return;
    if (!editorQs.length) {
      host.innerHTML = '<div class="empty"><h3>لا توجد أسئلة بعد</h3><p>أضف سؤالاً أو استورد قائمة أسئلة جاهزة.</p></div>';
      return;
    }
    var axes = {};
    editorQs.forEach(function (q) { if (q.axis) axes[q.axis] = 1; });
    var axisList = Object.keys(axes).map(function (a) { return '<option value="' + esc(a) + '"></option>'; }).join('');

    host.innerHTML = editorQs.map(function (q, i) {
      var typeOpts = Q_TYPES.map(function (t) {
        return '<option value="' + t.v + '"' + (q.type === t.v ? ' selected' : '') + '>' + esc(t.t) + '</option>';
      }).join('');
      return '<div class="q-card" data-qi="' + i + '">' +
        '<div class="q-head"><div class="q-num">' + (i + 1) + '</div>' +
          '<div class="q-tools">' +
            '<button class="icon-btn" data-move="up" title="أعلى">↑</button>' +
            '<button class="icon-btn" data-move="down" title="أسفل">↓</button>' +
            '<button class="icon-btn" data-del="1" title="حذف">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="q-grid">' +
          '<label class="field full" style="margin-bottom:0"><span class="lbl">نص السؤال</span>' +
            '<input type="text" data-f="text" value="' + esc(q.text) + '"></label>' +
          '<label class="field" style="margin-bottom:0"><span class="lbl">نوع السؤال</span>' +
            '<select data-f="type">' + typeOpts + '</select></label>' +
          '<label class="field" style="margin-bottom:0"><span class="lbl">المحور</span>' +
            '<input type="text" data-f="axis" list="axes-list" value="' + esc(q.axis || '') + '"></label>' +
          (q.type === 'scale' ?
            '<label class="field" style="margin-bottom:0"><span class="lbl">المقياس</span>' +
              '<select data-f="scale">' +
                '<option value="5"' + (qMax(q) === 5 ? ' selected' : '') + '>خماسي (5 خيارات)</option>' +
                '<option value="3"' + (qMax(q) === 3 ? ' selected' : '') + '>ثلاثي (3 خيارات)</option>' +
              '</select></label>' : '') +
          (q.type === 'choice' ?
            '<label class="field full" style="margin-bottom:0"><span class="lbl">الخيارات (كل خيار في سطر)</span>' +
              '<textarea data-f="options" class="mono">' + esc((q.options || []).join('\n')) + '</textarea></label>' : '') +
          '<label class="field full" style="margin-bottom:0;display:flex;align-items:center;gap:8px">' +
            '<input type="checkbox" data-f="required" style="width:auto"' + (q.required ? ' checked' : '') + '>' +
            '<span class="lbl" style="margin:0">سؤال مطلوب</span></label>' +
        '</div>' +
      '</div>';
    }).join('') + '<datalist id="axes-list">' + axisList + '</datalist>';

    Array.prototype.forEach.call(host.querySelectorAll('[data-qi]'), function (card) {
      var i = Number(card.getAttribute('data-qi'));
      Array.prototype.forEach.call(card.querySelectorAll('[data-f]'), function (inp) {
        var f = inp.getAttribute('data-f');
        var handler = function () {
          if (f === 'required') editorQs[i].required = inp.checked;
          else if (f === 'scale') editorQs[i].scale = Number(inp.value) === 3 ? 3 : 5;
          else if (f === 'options') editorQs[i].options = inp.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
          else editorQs[i][f] = inp.value;
          if (f === 'type') drawQuestions();
        };
        inp.addEventListener('change', handler);
        if (inp.type !== 'checkbox' && f !== 'type') inp.addEventListener('input', handler);
      });
      var delBtn = card.querySelector('[data-del]');
      if (delBtn) delBtn.onclick = function () { editorQs.splice(i, 1); drawQuestions(); };
      Array.prototype.forEach.call(card.querySelectorAll('[data-move]'), function (b) {
        b.onclick = function () {
          var dir = b.getAttribute('data-move');
          var j = dir === 'up' ? i - 1 : i + 1;
          if (j < 0 || j >= editorQs.length) return;
          var tmp = editorQs[i]; editorQs[i] = editorQs[j]; editorQs[j] = tmp;
          drawQuestions();
        };
      });
    });
  }

  function saveMsg(msg, kind) {
    var box = document.getElementById('save-msg');
    if (!box) return;
    if (!msg) { box.style.display = 'none'; box.textContent = ''; return; }
    box.className = 'alert' + (kind === 'ok' ? ' ok' : '');
    box.textContent = msg;
    box.style.display = 'block';
    if (kind === 'err') toast(msg);
    try { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* ignore */ }
  }

  function setSaveBusy(busy) {
    ['btn-save', 'btn-save-top'].forEach(function (id) {
      var b = document.getElementById(id);
      if (!b) return;
      b.disabled = !!busy;
      b.textContent = busy ? 'جارٍ الحفظ…' : 'حفظ الاستبيان';
    });
  }

  async function saveSurvey() {
    try {
      await doSaveSurvey();
    } catch (e) {
      setSaveBusy(false);
      saveMsg('تعذر الحفظ: ' + ((e && e.message) || e), 'err');
    }
  }

  async function doSaveSurvey() {
    saveMsg('');
    if (!editorQs.length) {
      var pasteEl = document.getElementById('paste-text');
      if (pasteEl && pasteEl.value.trim()) {
        var parsed = parseQuestionsText(pasteEl.value, (document.getElementById('paste-axis') || {}).value || '');
        if (parsed.items && parsed.items.length) {
          applyParsed(parsed);
          drawQuestions();
          toast('اتعرفنا على ' + parsed.items.length + ' سؤال من النص الملصوق', 'ok');
        }
      }
    }
    var titleEl = document.getElementById('sv-title');
    var title = titleEl ? titleEl.value.trim() : '';
    var desc = document.getElementById('sv-desc').value.trim();
    var status = document.getElementById('sv-status').value;
    var stdEl = document.getElementById('sv-standard');
    var stdId = staff.role === 'standard' ? staff.standard_id : (stdEl ? stdEl.value : '');
    if (!title) { saveMsg('اكتب عنوان الاستبيان الأول.', 'err'); if (titleEl) { titleEl.focus(); titleEl.scrollIntoView({ block: 'center' }); } return; }
    if (!editorQs.length) { saveMsg('أضف سؤالاً واحداً على الأقل قبل الحفظ.', 'err'); return; }
    var badIdx = -1;
    editorQs.forEach(function (q, i) { if (badIdx < 0 && (!q.text || !q.text.trim())) badIdx = i; });
    if (badIdx >= 0) {
      saveMsg('السؤال رقم ' + (badIdx + 1) + ' بدون نص — اكتب نصه أو امسحه، وبعدين احفظ.', 'err');
      var card = document.querySelector('#q-list [data-qi="' + badIdx + '"]');
      if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      return;
    }
    if (!stdId) { saveMsg('حدد المعيار الأول.', 'err'); return; }

    var payload = {
      title: title, description: desc, status: status, standard_id: stdId,
      questions: editorQs.map(function (q) {
        return {
          id: q.id || qid(), type: q.type, axis: q.axis || '', text: q.text.trim(),
          scale: q.type === 'scale' ? qMax(q) : undefined,
          options: q.type === 'choice' ? (q.options || []) : undefined,
          required: !!q.required
        };
      }),
      updated_at: new Date().toISOString()
    };
    setSaveBusy(true);
    saveMsg('جارٍ الحفظ…', 'ok');
    try {
      if (editorMeta.id) {
        await rest('sv_surveys?id=eq.' + editorMeta.id, { method: 'PATCH', body: payload, prefer: 'return=minimal' });
        try { sessionStorage.setItem('sv_flash', 'تم حفظ تعديلات الاستبيان'); } catch (e) { /* ignore */ }
        location.hash = '/survey/' + editorMeta.id;
      } else {
        payload.created_by = staff.id;
        var rows = await rest('sv_surveys', { method: 'POST', body: payload, prefer: 'return=representation' });
        if (!rows || !rows.length || !rows[0].id) throw new Error('السيرفر لم يرجع بيانات الاستبيان');
        try { sessionStorage.setItem('sv_flash', 'تم إنشاء الاستبيان بنجاح'); } catch (e) { /* ignore */ }
        location.hash = '/survey/' + rows[0].id;
      }
    } catch (e) {
      setSaveBusy(false);
      saveMsg('تعذر الحفظ: ' + ((e && e.message) || e), 'err');
      toast('تعذر الحفظ: ' + ((e && e.message) || e));
    }
  }

  async function deleteSurvey() {
    if (!confirm('سيتم حذف الاستبيان وكل استجاباته نهائياً. هل تريد المتابعة؟')) return;
    try {
      await rest('sv_surveys?id=eq.' + editorMeta.id, { method: 'DELETE', prefer: 'return=minimal' });
      location.hash = '/';
    } catch (e) { toast('تعذر الحذف: ' + e.message); }
  }

  /* ---------------- analysis ---------------- */
  function analyze(survey, responses) {
    var qs = survey.questions || [];
    var out = { qs: qs, n: responses.length, max: sMax(qs), perQ: {}, axes: [], overall: null, strengths: [], weaknesses: [] };
    var axisAcc = {};
    qs.forEach(function (q) {
      out.perQ[q.id] = { q: q, nums: [], counts: {}, texts: [], axis: q.axis || 'بدون محور' };
    });
    responses.forEach(function (r) {
      var a = r.answers || {};
      qs.forEach(function (q) {
        var v = a[q.id];
        if (v === undefined || v === null || v === '') return;
        var rec = out.perQ[q.id];
        if (q.type === 'scale') {
          var num = Number(v);
          if (!isNaN(num)) { rec.nums.push(num); rec.counts[num] = (rec.counts[num] || 0) + 1; }
        } else if (q.type === 'yesno') {
          var k = (v === true || v === 'yes' || v === 'نعم') ? 'نعم' : 'لا';
          rec.counts[k] = (rec.counts[k] || 0) + 1;
        } else if (q.type === 'choice') {
          rec.counts[v] = (rec.counts[v] || 0) + 1;
        } else {
          rec.texts.push(String(v));
        }
      });
    });

    var allNums = [];
    qs.forEach(function (q) {
      var rec = out.perQ[q.id];
      if (q.type !== 'scale' || !rec.nums.length) return;
      var avg = rec.nums.reduce(function (a, b) { return a + b; }, 0) / rec.nums.length;
      rec.avg = avg;
      allNums = allNums.concat(rec.nums);
      var ax = rec.axis;
      if (!axisAcc[ax]) axisAcc[ax] = { name: ax, nums: [], questions: [] };
      axisAcc[ax].nums = axisAcc[ax].nums.concat(rec.nums);
      axisAcc[ax].questions.push({ text: q.text, avg: avg });
    });
    out.overall = allNums.length ? allNums.reduce(function (a, b) { return a + b; }, 0) / allNums.length : null;
    out.axes = Object.keys(axisAcc).map(function (k) {
      var a = axisAcc[k];
      return { name: k, avg: a.nums.reduce(function (x, y) { return x + y; }, 0) / a.nums.length, count: a.nums.length, questions: a.questions };
    }).sort(function (a, b) { return b.avg - a.avg; });

    out.strengths = out.axes.filter(function (a) { return a.avg >= out.max * 0.8; });
    out.weaknesses = out.axes.filter(function (a) { return a.avg < out.max * 0.7; });
    if (!out.strengths.length && out.axes.length) out.strengths = [out.axes[0]];
    if (!out.weaknesses.length && out.axes.length > 1) out.weaknesses = [out.axes[out.axes.length - 1]];
    return out;
  }

  async function renderAnalysis(id) {
    loading();
    var survey, responses;
    try {
      var rows = await rest('sv_surveys?select=*,sv_standards(name,code)&id=eq.' + id);
      if (!rows || !rows.length) throw new Error('الاستبيان غير موجود أو خارج صلاحيتك');
      survey = rows[0];
      responses = await rest('sv_responses?select=id,answers,submitted_at&survey_id=eq.' + id + '&order=submitted_at.asc');
    } catch (e) {
      shell('surveys', '<div class="card"><p class="alert">' + esc(e.message) + '</p><a class="btn" href="#/">رجوع</a></div>');
      return;
    }
    var a = analyze(survey, responses || []);
    var std = survey.sv_standards ? survey.sv_standards.code + ' — ' + survey.sv_standards.name : '';

    var M = a.max;
    var axisHtml = a.axes.map(function (ax) {
      var pct = (ax.avg / M) * 100;
      var cls = ax.avg >= M * 0.8 ? 'gold' : (ax.avg < M * 0.7 ? 'red' : '');
      return '<div class="axis-row">' +
        '<div class="axis-top"><span class="axis-name">' + esc(ax.name) + '</span>' +
        '<span class="axis-score">' + fmt(ax.avg) + ' من ' + M + '</span></div>' +
        '<div class="bar ' + cls + '"><span style="width:' + pct + '%"></span></div>' +
        '<div class="hint">' + ax.count + ' إجابة على أسئلة هذا المحور</div>' +
      '</div>';
    }).join('') || '<p class="hint">لا توجد أسئلة مقياس بعد.</p>';

    var qHtml = a.qs.map(function (q, i) {
      var rec = a.perQ[q.id];
      var inner = '';
      if (q.type === 'scale') {
        var max = 0;
        for (var k in rec.counts) max = Math.max(max, rec.counts[k]);
        var scaleNums = [];
        for (var sn = 1; sn <= qMax(q); sn++) scaleNums.push(sn);
        var cols = scaleNums.map(function (n) {
          var c = rec.counts[n] || 0;
          var h = max ? Math.max(3, (c / max) * 52) : 3;
          return '<div class="col"><div class="fill" style="height:' + h + 'px" title="' + c + '"></div>' +
            '<div class="cap">' + n + '</div></div>';
        }).join('');
        inner = '<div class="hint">المتوسط: <strong>' + (rec.avg !== undefined ? fmt(rec.avg) : '—') + '</strong> من ' + qMax(q) + ' — عدد الإجابات: ' + rec.nums.length + '</div>' +
          '<div class="dist">' + cols + '</div>';
      } else if (q.type === 'choice' || q.type === 'yesno') {
        var total = 0;
        for (var kk in rec.counts) total += rec.counts[kk];
        var keys = q.type === 'yesno' ? ['نعم', 'لا'] : Object.keys(rec.counts);
        inner = keys.map(function (key) {
          var c = rec.counts[key] || 0;
          var pct = total ? (c / total) * 100 : 0;
          return '<div style="margin-bottom:8px"><div class="axis-top"><span class="axis-name">' + esc(key) + '</span>' +
            '<span class="axis-score">' + c + ' (' + fmt(pct, 1) + '%)</span></div>' +
            '<div class="bar"><span style="width:' + pct + '%"></span></div></div>';
        }).join('') || '<p class="hint">لا توجد إجابات.</p>';
      } else {
        inner = rec.texts.length
          ? rec.texts.slice(0, 40).map(function (t) { return '<div class="answer-text">' + esc(t) + '</div>'; }).join('')
          : '<p class="hint">لا توجد إجابات نصية.</p>';
      }
      return '<div class="q-block"><div class="q-text">' + (i + 1) + '. ' + esc(q.text) +
        (q.axis ? ' <span class="tag">' + esc(q.axis) + '</span>' : '') + '</div>' + inner + '</div>';
    }).join('');

    var swHtml = '<div class="sw">' +
      '<div class="sw-box strength"><h4>نقاط القوة</h4>' +
        (a.strengths.length ? '<ul>' + a.strengths.map(function (x) {
          return '<li>' + esc(x.name) + ' — متوسط ' + fmt(x.avg) + ' من ' + M + '</li>';
        }).join('') + '</ul>' : '<p class="hint">لا توجد بيانات كافية.</p>') +
      '</div>' +
      '<div class="sw-box weakness"><h4>نقاط تحتاج تحسيناً</h4>' +
        (a.weaknesses.length ? '<ul>' + a.weaknesses.map(function (x) {
          return '<li>' + esc(x.name) + ' — متوسط ' + fmt(x.avg) + ' من ' + M + '</li>';
        }).join('') + '</ul>' : '<p class="hint">لا توجد بيانات كافية.</p>') +
      '</div>' +
    '</div>';

    var flash = '';
    try { flash = sessionStorage.getItem('sv_flash') || ''; sessionStorage.removeItem('sv_flash'); } catch (e) { flash = ''; }
    var body = '' +
      (flash ? '<div class="alert ok">' + esc(flash) + '</div>' : '') +
      '<div class="page-head no-print">' +
        '<div><h1>' + esc(survey.title) + '</h1>' +
          '<div class="sub">' + esc(std) + ' · <span class="pill ' + esc(survey.status) + '">' + esc(STATUS_LABEL[survey.status] || survey.status) + '</span></div></div>' +
        '<div class="btn-row">' +
          '<a class="btn ghost" href="#/survey/' + id + '/edit">تعديل</a>' +
          '<button class="btn ghost" id="btn-export">تصدير Excel</button>' +
          '<button class="btn ghost" id="btn-pdf">تحميل PDF للنتائج</button>' +
          '<button class="btn ghost" id="btn-print">طباعة النتائج</button>' +
          '<a class="btn ghost" href="#/">رجوع</a>' +
        '</div>' +
      '</div>' +
      (survey.status === 'live' ?
        '<div class="card no-print"><h3 style="margin-bottom:10px">رابط المشاركة</h3>' +
        '<div class="copy-row"><input type="text" readonly value="' + esc(surveyLink(id)) + '" id="share-url">' +
        '<button class="btn sm" id="btn-copy">نسخ الرابط</button>' +
        '<a class="btn sm ghost" href="' + esc(surveyLink(id)) + '" target="_blank">فتح</a></div>' +
        '<div class="hint">يشارك الرابط مع المستهدفين — لا يحتاجون إلى حساب للدخول.</div></div>' : '') +
      '<div class="grid cols-3">' +
        kpi('الاستجابات', a.n, 'عدد المشاركات المسجلة') +
        kpi('عدد الأسئلة', a.qs.length, 'في هذا الاستبيان') +
        kpi('المتوسط العام', a.overall !== null ? fmt(a.overall) + ' من ' + a.max : '—', 'على أسئلة المقياس') +
      '</div>' +
      '<div class="card"><h2>تحليل المحاور</h2>' + axisHtml + '</div>' +
      '<div class="card"><h2>نقاط القوة والضعف</h2>' + swHtml + '</div>' +
      '<div class="card"><h2>تفصيل الأسئلة والاستجابات</h2>' + (qHtml || '<p class="hint">لا توجد أسئلة.</p>') + '</div>';

    shell('surveys', body);

    var cp = document.getElementById('btn-copy');
    if (cp) cp.onclick = function () { copyText(surveyLink(id), 'تم نسخ رابط المشاركة'); };
    document.getElementById('btn-print').onclick = function () { printDoc(resultsHtml(survey, std, a)); };
    document.getElementById('btn-pdf').onclick = function () {
      downloadPdf(resultsHtml(survey, std, a), safeName(survey.title) + ' - النتائج.pdf');
    };
    document.getElementById('btn-export').onclick = function () { exportCsv(survey, responses || []); };
  }

  function answerText(q, v) {
    if (v === undefined || v === null || v === '') return '';
    if (q.type === 'scale') return String(v) + ' من ' + qMax(q);
    if (q.type === 'yesno') return (v === true || v === 'yes' || v === 'نعم') ? 'نعم' : 'لا';
    return String(v);
  }

  function exportCsv(survey, responses) {
    var qs = survey.questions || [];
    var head = ['#', 'تاريخ الإرسال'].concat(qs.map(function (q) { return q.text; }));
    var lines = [head];
    responses.forEach(function (r, i) {
      lines.push([i + 1, fmtDate(r.submitted_at)].concat(qs.map(function (q) { return answerText(q, (r.answers || {})[q.id]); })));
    });
    var csv = '\ufeff' + lines.map(function (row) {
      return row.map(function (c) { return '"' + String(c === null || c === undefined ? '' : c).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var aEl = document.createElement('a');
    aEl.href = url;
    aEl.download = (survey.title || 'survey').replace(/[\\/:*?"<>|]/g, '-') + '.csv';
    document.body.appendChild(aEl); aEl.click(); document.body.removeChild(aEl);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  /* ---------------- print & pdf ---------------- */
  var DOC_UNIT = 'وحدة الاستبيانات الإلكترونية';
  var DOC_COLLEGE = 'كلية علوم الرياضة – جامعة طنطا';

  function docHead(title, sub) {
    var d = '';
    try { d = new Date().toLocaleDateString('ar-EG-u-nu-latn', { dateStyle: 'long' }); } catch (e) { d = ''; }
    return '<div class="pd-head">' +
      '<div class="pd-unit">' + DOC_UNIT + '</div>' +
      '<div class="pd-college">' + DOC_COLLEGE + '</div>' +
      '<div class="pd-title">' + esc(title || 'بدون عنوان') + '</div>' +
      (sub ? '<div class="pd-sub">' + esc(sub) + '</div>' : '') +
      (d ? '<div class="pd-date">' + esc(d) + '</div>' : '') +
      '</div>';
  }

  function surveyFormHtml(survey, stdName) {
    var qs = survey.questions || [];
    var body = qs.map(function (q, i) {
      var ans;
      if (q.type === 'scale') {
        var labs = qLabels(q), mx = qMax(q), cells = [];
        for (var n = mx; n >= 1; n--) cells.push('<span class="pd-opt"><span class="pd-box"></span>' + labs[n - 1] + '</span>');
        ans = '<div class="pd-opts">' + cells.join('') + '</div>';
      } else if (q.type === 'yesno') {
        ans = '<div class="pd-opts"><span class="pd-opt"><span class="pd-box"></span>نعم</span>' +
          '<span class="pd-opt"><span class="pd-box"></span>لا</span></div>';
      } else if (q.type === 'choice') {
        ans = '<div class="pd-opts">' + (q.options || []).map(function (o) {
          return '<span class="pd-opt"><span class="pd-box"></span>' + esc(o) + '</span>';
        }).join('') + '</div>';
      } else {
        ans = '<div class="pd-lines"><span></span><span></span><span></span></div>';
      }
      return '<div class="pd-q">' +
        '<div class="pd-qtext">' + (i + 1) + '. ' + esc(q.text || '') +
        (q.axis ? ' <span class="pd-tag">' + esc(q.axis) + '</span>' : '') +
        (q.required === false ? ' <span class="pd-tag pd-opt-tag">اختياري</span>' : '') + '</div>' + ans + '</div>';
    }).join('');
    return docHead(survey.title, stdName + (survey.description ? ' — ' + survey.description : '')) +
      (body || '<p class="pd-empty">لا توجد أسئلة في هذا الاستبيان.</p>') +
      '<div class="pd-foot">' + DOC_UNIT + ' — ' + DOC_COLLEGE + '</div>';
  }

  function resultsHtml(survey, stdName, a) {
    var kpis = '<table class="pd-kpi"><tr>' +
      '<td><div class="pd-kpi-v">' + a.n + '</div><div class="pd-kpi-l">عدد الاستجابات</div></td>' +
      '<td><div class="pd-kpi-v">' + a.qs.length + '</div><div class="pd-kpi-l">عدد الأسئلة</div></td>' +
      '<td><div class="pd-kpi-v">' + (a.overall !== null ? fmt(a.overall) + ' من ' + a.max : '—') + '</div><div class="pd-kpi-l">المتوسط العام</div></td>' +
      '</tr></table>';

    var axis = a.axes.length ? '<h2 class="pd-h2">تحليل المحاور</h2>' +
      '<table class="pd-tbl"><thead><tr><th>المحور</th><th>المتوسط</th><th>عدد الإجابات</th></tr></thead><tbody>' +
      a.axes.map(function (ax) {
        return '<tr><td>' + esc(ax.name) + '</td><td>' + fmt(ax.avg) + ' من ' + a.max + '</td><td>' + ax.count + '</td></tr>';
      }).join('') + '</tbody></table>' : '';

    var sw = '<h2 class="pd-h2">نقاط القوة والضعف</h2><table class="pd-tbl pd-sw"><tbody>' +
      '<tr><th>نقاط القوة</th><td>' + (a.strengths.length ? a.strengths.map(function (x) {
        return esc(x.name) + ' — متوسط ' + fmt(x.avg) + ' من ' + a.max;
      }).join('<br>') : 'لا توجد بيانات كافية.') + '</td></tr>' +
      '<tr><th>نقاط تحتاج تحسيناً</th><td>' + (a.weaknesses.length ? a.weaknesses.map(function (x) {
        return esc(x.name) + ' — متوسط ' + fmt(x.avg) + ' من ' + a.max;
      }).join('<br>') : 'لا توجد بيانات كافية.') + '</td></tr>' +
      '</tbody></table>';

    var qs = a.qs.map(function (q, i) {
      var rec = a.perQ[q.id];
      var rows = '';
      var tag = q.axis ? ' <span class="pd-tag">' + esc(q.axis) + '</span>' : '';
      var head = '<div class="pd-qtext">' + (i + 1) + '. ' + esc(q.text || '') + tag + '</div>';
      if (q.type === 'scale') {
        rows = (function () { var arr = []; for (var sn = 1; sn <= qMax(q); sn++) arr.push(sn); return arr; })().map(function (n) {
          var c = rec.counts[n] || 0;
          var pct = rec.nums.length ? (c / rec.nums.length) * 100 : 0;
          return '<tr><td>' + n + '</td><td>' + c + '</td><td>' + fmt(pct, 1) + '%</td></tr>';
        }).join('');
        return '<div class="pd-q">' + head +
          '<div class="pd-meta">المتوسط: ' + (rec.avg !== undefined ? fmt(rec.avg) : '—') + ' من ' + qMax(q) + ' — عدد الإجابات: ' + rec.nums.length + '</div>' +
          '<table class="pd-tbl pd-small"><thead><tr><th>الدرجة</th><th>التكرار</th><th>النسبة</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
      }
      if (q.type === 'choice' || q.type === 'yesno') {
        var total = 0;
        for (var k in rec.counts) total += rec.counts[k];
        var keys = q.type === 'yesno' ? ['نعم', 'لا'] : Object.keys(rec.counts);
        rows = keys.map(function (key) {
          var c = rec.counts[key] || 0;
          return '<tr><td>' + esc(key) + '</td><td>' + c + '</td><td>' + fmt(total ? (c / total) * 100 : 0, 1) + '%</td></tr>';
        }).join('');
        return '<div class="pd-q">' + head +
          '<div class="pd-meta">عدد الإجابات: ' + total + '</div>' +
          '<table class="pd-tbl pd-small"><thead><tr><th>الخيار</th><th>التكرار</th><th>النسبة</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
      }
      return '<div class="pd-q">' + head +
        '<div class="pd-meta">إجابات نصية: ' + rec.texts.length + '</div></div>';
    }).join('');

    return docHead(survey.title, stdName + ' — النتائج والتحليل') + kpis + axis + sw +
      '<h2 class="pd-h2">تفصيل الأسئلة</h2>' + (qs || '<p class="pd-empty">لا توجد أسئلة.</p>') +
      '<div class="pd-foot">' + DOC_UNIT + ' — ' + DOC_COLLEGE + '</div>';
  }

  function pdHost() {
    var host = document.getElementById('print-doc');
    if (!host) { host = document.createElement('div'); host.id = 'print-doc'; document.body.appendChild(host); }
    return host;
  }

  function printDoc(html) {
    var host = pdHost();
    host.innerHTML = '<div class="pd-page">' + html + '</div>';
    document.body.classList.add('printing');
    setTimeout(function () {
      try { window.print(); } catch (e) { toast('تعذر فتح نافذة الطباعة'); }
      setTimeout(function () {
        document.body.classList.remove('printing');
        host.innerHTML = '';
      }, 600);
    }, 80);
  }

  async function renderPdfUri(html) {
    var host = pdHost();
    host.innerHTML = '<div class="pd-page">' + html + '</div>';
    await new Promise(function (r) { setTimeout(r, 200); });
    var canvas = await window.html2canvas(host.firstChild, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
    var pdf = new window.jspdf.jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
    var pw = 210, ph = 297;
    var imgW = pw, imgH = canvas.height * pw / canvas.width;
    var img = canvas.toDataURL('image/jpeg', 0.92);
    var y = 0;
    while (y < imgH - 1) {
      pdf.addImage(img, 'JPEG', 0, -y, imgW, imgH);
      y += ph;
      if (y < imgH - 1) pdf.addPage();
    }
    host.innerHTML = '';
    return pdf.output('datauristring');
  }

  async function downloadPdf(html, filename) {
    if (!window.html2canvas || !window.jspdf) { toast('أداة PDF لم تُحمَّل — استخدم الطباعة'); return; }
    toast('جارٍ تجهيز الملف…', 'ok');
    try {
      var uri = await renderPdfUri(html);
      var aEl = document.createElement('a');
      aEl.href = uri;
      aEl.download = filename;
      document.body.appendChild(aEl); aEl.click(); document.body.removeChild(aEl);
      toast('تم تنزيل ملف PDF', 'ok');
    } catch (e) {
      toast('تعذر إنشاء الملف: ' + e.message);
    }
  }

  function safeName(s) { return String(s || 'استبيان').replace(/[\\/:*?"<>|]/g, '-').slice(0, 60); }

  function currentFormSurvey() {
    var t = document.getElementById('sv-title');
    var d = document.getElementById('sv-desc');
    return {
      title: (t && t.value) || editorMeta.title || '',
      description: (d && d.value) || '',
      questions: editorQs || []
    };
  }

  function currentStdName() {
    var sel = document.getElementById('sv-standard');
    var sid = (sel && !sel.disabled) ? sel.value : (editorMeta.standard_id || (staff && staff.standard_id));
    var s = (cache.standards || []).filter(function (x) { return x.id === sid; })[0];
    return s ? s.code + ' — ' + s.name : '';
  }

  /* ---------------- standards ---------------- */
  async function renderStandards() {
    loading();
    var canEdit = staff.role === 'super' || staff.role === 'quality';
    var isHead = staff.role === 'standard';
    var stdQuery = 'sv_standards?select=id,code,name,sort_order,sv_surveys(count)&order=sort_order.asc';
    if (isHead && staff.standard_id) stdQuery += '&id=eq.' + staff.standard_id;
    var rows;
    try { rows = await rest(stdQuery); }
    catch (e) { shell('standards', '<div class="card"><p class="alert">' + esc(e.message) + '</p></div>'); return; }
    cache.standards = rows || [];

    var body = '<div class="page-head"><div><h1>المعايير</h1>' +
      '<div class="sub">' + (canEdit
        ? 'قائمة المعايير التي تُبنى عليها الاستبيانات. تُضاف وتُعدل من هنا دون الحاجة إلى تعديل الموقع.'
        : 'المعيار المسؤول عنه حسابك.') + '</div></div></div>';

    if (canEdit) {
      body += '<div class="card"><h2>إضافة معيار</h2><div class="grid cols-3">' +
        '<label class="field"><span class="lbl">كود المعيار</span><input type="text" id="std-code" placeholder="STD-2"></label>' +
        '<label class="field"><span class="lbl">اسم المعيار</span><input type="text" id="std-name" placeholder="المعيار الثاني: ..."></label>' +
        '<div style="display:flex;align-items:flex-end"><button class="btn gold block" id="btn-add-std">إضافة</button></div>' +
        '</div></div>';
    }

    body += '<div class="card"><h2>' + (isHead ? 'معيارك' : 'المعايير المسجلة') + '</h2>' +
      (rows.length ? '<div class="table-wrap"><table class="data"><thead><tr><th>الكود</th><th>الاسم</th><th>عدد الاستبيانات</th>' +
        (canEdit ? '<th>إجراءات</th>' : '') + '</tr></thead><tbody>' +
        rows.map(function (s) {
          var c = (s.sv_surveys && s.sv_surveys[0] && s.sv_surveys[0].count) || 0;
          return '<tr><td data-label="الكود"><span class="tag">' + esc(s.code) + '</span></td>' +
            '<td data-label="الاسم"><span class="cell-title">' + esc(s.name) + '</span></td>' +
            '<td data-label="الاستبيانات">' + c + '</td>' +
            (canEdit ? '<td data-label="إجراءات"><button class="btn sm danger" data-del-std="' + s.id + '">حذف</button></td>' : '') +
            '</tr>';
        }).join('') + '</tbody></table></div>' : '<p class="hint">لا توجد معايير.</p>') + '</div>';

    shell('standards', body);

    if (canEdit) {
      document.getElementById('btn-add-std').onclick = async function () {
        var code = document.getElementById('std-code').value.trim();
        var name = document.getElementById('std-name').value.trim();
        if (!code || !name) { toast('اكتب كود المعيار واسمه'); return; }
        try {
          await rest('sv_standards', { method: 'POST', body: { code: code, name: name, sort_order: 100 }, prefer: 'return=minimal' });
          toast('تمت إضافة المعيار', 'ok');
          renderStandards();
        } catch (e) { toast('تعذر الإضافة: ' + e.message); }
      };
      Array.prototype.forEach.call(document.querySelectorAll('[data-del-std]'), function (b) {
        b.onclick = async function () {
          if (!confirm('حذف المعيار؟ لا يمكن الحذف إذا كانت هناك استبيانات مرتبطة به.')) return;
          try {
            await rest('sv_standards?id=eq.' + b.getAttribute('data-del-std'), { method: 'DELETE', prefer: 'return=minimal' });
            renderStandards();
          } catch (e) { toast('تعذر الحذف: ' + e.message); }
        };
      });
    }
  }

  /* ---------------- staff ---------------- */
  async function renderStaff() {
    if (staff.role !== 'super') { location.hash = '/'; return; }
    loading();
    var rows, stds;
    try {
      rows = await rest('sv_staff?select=id,username,display_name,role,standard_id&order=created_at.asc');
      stds = await rest('sv_standards?select=id,code,name&order=sort_order.asc');
      cache.standards = stds || [];
    } catch (e) { shell('staff', '<div class="card"><p class="alert">' + esc(e.message) + '</p></div>'); return; }

    var stdOpts = stds.map(function (s) { return '<option value="' + s.id + '">' + esc(s.code + ' — ' + s.name) + '</option>'; }).join('');

    var body = '<div class="page-head"><div><h1>فريق العمل</h1>' +
      '<div class="sub">حسابات الدخول: مدير الوحدة، مدير الجودة، ورؤساء المعايير.</div></div></div>' +
      '<div class="card"><h2>إضافة حساب</h2>' +
        '<div class="grid cols-2">' +
          '<label class="field"><span class="lbl">اسم المستخدم</span><input type="text" id="st-user" placeholder="std2"></label>' +
          '<label class="field"><span class="lbl">الاسم المعروض</span><input type="text" id="st-name" placeholder="رئيس المعيار الثاني"></label>' +
          '<label class="field"><span class="lbl">الدور</span><select id="st-role">' +
            '<option value="standard">رئيس معيار</option>' +
            '<option value="quality">مدير الجودة</option>' +
            '<option value="super">مدير وحدة الاستبيانات</option>' +
          '</select></label>' +
          '<label class="field"><span class="lbl">المعيار (لرئيس المعيار)</span><select id="st-standard">' + stdOpts + '</select></label>' +
          '<label class="field"><span class="lbl">كلمة المرور المبدئية</span><input type="password" id="st-pass" autocomplete="new-password" placeholder="10 أحرف على الأقل"></label>' +
          '<div style="display:flex;align-items:flex-end"><button class="btn gold block" id="btn-add-staff">إنشاء الحساب</button></div>' +
        '</div>' +
        '<div class="hint">بعد إنشاء الحساب تقدر تبعت للعضو «لينك دخول» من الجدول تحت، وهو يكتب كلمة المرور بنفسه.</div>' +
      '</div>' +
      '<div class="card tight" id="link-box" style="display:none;margin-bottom:14px">' +
        '<div class="hint" id="link-for" style="margin-bottom:8px"></div>' +
        '<div class="copy-row"><input type="text" id="link-input" readonly>' +
        '<button class="btn sm" id="link-copy">نسخ</button></div>' +
        '<div class="hint" id="link-exp"></div>' +
      '</div>' +
      '<div class="card"><h2>الحسابات الحالية</h2>' +
      '<div class="hint" style="margin-bottom:10px">زرار «نسخ لينك الدخول» بيولّد رابط لكل عضو، والعضو يفتحه ويكتب كلمة المرور بنفسه. اللينك صالح مرة واحدة وبحد أقصى 7 أيام، وبعدها يبطل. الباسوردات الحالية ما بتتغيّرش.</div>' +
      '<div class="table-wrap"><table class="data"><thead><tr>' +
        '<th>اسم المستخدم</th><th>الاسم</th><th>الدور</th><th>المعيار</th><th>رابط الدخول</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr><td data-label="اسم المستخدم"><span class="mono">' + esc(r.username) + '</span></td>' +
            '<td data-label="الاسم">' + esc(r.display_name) + '</td>' +
            '<td data-label="الدور"><span class="badge ' + roleCls(r.role) + '" style="background:#eef4fb;color:#1b4470;border-color:#d6e4f2">' + esc(roleLabel(r.role)) + '</span></td>' +
            '<td data-label="المعيار">' + esc(r.standard_id ? standardName(r.standard_id) : '—') + '</td>' +
            '<td data-label="رابط الدخول"><button class="btn sm ghost" data-link="' + r.id + '" data-name="' + esc(r.display_name) + '">نسخ لينك الدخول</button></td></tr>';
        }).join('') + '</tbody></table></div></div>';

    shell('staff', body);
    var linkBox = document.getElementById('link-box');
    function showLink(name, url, exp) {
      document.getElementById('link-for').textContent = 'لينك دخول ' + name + ' — ابعتهوله في رسالة، وهو يكتب كلمة المرور بنفسه.';
      document.getElementById('link-input').value = url;
      document.getElementById('link-exp').textContent = 'صالح مرة واحدة، وبحد أقصى حتى ' + fmtDate(exp) + '.';
      linkBox.style.display = 'block';
      try { linkBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* ignore */ }
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-link]'), function (b) {
      b.onclick = async function () {
        b.disabled = true;
        try {
          var res = await rest('rpc/sv_pw_token_create', { method: 'POST', body: { p_user_id: b.getAttribute('data-link') } });
          var url = location.origin + location.pathname + '#/set-password/' + res.token;
          showLink(res.display_name || b.getAttribute('data-name'), url, res.expires_at);
          copyText(url, 'تم نسخ لينك الدخول');
        } catch (e) { toast('تعذر توليد اللينك: ' + e.message); }
        b.disabled = false;
      };
    });
    var lc = document.getElementById('link-copy');
    if (lc) lc.onclick = function () { copyText(document.getElementById('link-input').value, 'تم نسخ لينك الدخول'); };
    document.getElementById('btn-add-staff').onclick = async function () {
      var u = document.getElementById('st-user').value.trim();
      var n = document.getElementById('st-name').value.trim();
      var r = document.getElementById('st-role').value;
      var sid = r === 'standard' ? document.getElementById('st-standard').value : null;
      var p = document.getElementById('st-pass').value;
      if (!u || !p) { toast('اكتب اسم المستخدم وكلمة المرور'); return; }
      if (p.length < 8) { toast('كلمة المرور قصيرة (8 أحرف على الأقل)'); return; }
      try {
        await rest('rpc/sv_create_staff', {
          method: 'POST',
          body: { p_username: u, p_password: p, p_display_name: n || u, p_role: r, p_standard_id: sid }
        });
        toast('تم إنشاء الحساب', 'ok');
        renderStaff();
      } catch (e) { toast('تعذر الإنشاء: ' + e.message); }
    };
  }

  function renderAccount() {
    var body = '' +
      '<div class="page-head"><div><h1>تغيير كلمة المرور</h1>' +
      '<div class="sub">' + esc(staff.display_name || staff.username) + ' — ' + esc(staff.username) + '</div></div>' +
      '<a class="btn ghost" href="#/">رجوع</a></div>' +
      '<div class="card" style="max-width:540px">' +
        '<div id="ac-err" class="alert" style="display:none"></div>' +
        '<div id="ac-ok" class="alert ok" style="display:none"></div>' +
        '<label class="field"><span class="lbl">كلمة المرور الحالية</span>' +
          '<input type="password" id="ac-cur" autocomplete="current-password"></label>' +
        '<label class="field"><span class="lbl">كلمة المرور الجديدة</span>' +
          '<input type="password" id="ac-new" autocomplete="new-password">' +
          '<div class="hint">8 أحرف على الأقل.</div></label>' +
        '<label class="field"><span class="lbl">تأكيد كلمة المرور الجديدة</span>' +
          '<input type="password" id="ac-new2" autocomplete="new-password"></label>' +
        '<button class="btn gold" id="ac-save">حفظ كلمة المرور</button>' +
      '</div>';
    shell('account', body);
    document.getElementById('ac-save').onclick = async function () {
      var err = document.getElementById('ac-err'), ok = document.getElementById('ac-ok');
      var cur = document.getElementById('ac-cur').value;
      var n1 = document.getElementById('ac-new').value;
      var n2 = document.getElementById('ac-new2').value;
      err.style.display = 'none'; ok.style.display = 'none';
      if (!cur) { err.textContent = 'اكتب كلمة المرور الحالية'; err.style.display = 'block'; return; }
      if (n1.length < 8) { err.textContent = 'كلمة المرور الجديدة قصيرة (8 أحرف على الأقل)'; err.style.display = 'block'; return; }
      if (n1 !== n2) { err.textContent = 'كلمتا المرور الجديدتان غير متطابقتين'; err.style.display = 'block'; return; }
      var btn = document.getElementById('ac-save');
      btn.disabled = true; btn.textContent = 'جارٍ الحفظ…';
      try {
        await changePassword(cur, n1);
        ok.textContent = 'تم تغيير كلمة المرور بنجاح. استخدمها في الدخول من المرة القادمة.';
        ok.style.display = 'block';
        document.getElementById('ac-cur').value = '';
        document.getElementById('ac-new').value = '';
        document.getElementById('ac-new2').value = '';
      } catch (e) {
        err.textContent = e.message || 'تعذر تغيير كلمة المرور';
        err.style.display = 'block';
      }
      btn.disabled = false; btn.textContent = 'حفظ كلمة المرور';
    };
  }

  /* ---------------- participant ---------------- */
  async function renderParticipant(id) {
    loading('جارٍ تحميل الاستبيان…');
    var rows;
    try {
      var q = 'sv_surveys?select=id,title,description,questions,status,sv_standards(name,code)&id=eq.' + id;
      if (!session) q += '&status=eq.live';
      rows = await rest(q, { anon: !session });
    } catch (e) {
      rows = null;
    }
    if (!rows || !rows.length) {
      app().innerHTML = '<div class="pub-wrap"><div class="card empty"><h3>الاستبيان غير متاح</h3>' +
        '<p>ربما تم إغلاق الاستبيان أو أن الرابط غير صحيح.</p></div></div>';
      return;
    }
    var survey = rows[0];
    if (survey.status !== 'live' && !session) {
      app().innerHTML = '<div class="pub-wrap"><div class="card empty"><h3>الاستبيان غير متاح حالياً</h3></div></div>';
      return;
    }
    var qs = survey.questions || [];
    var answers = {};

    var qHtml = qs.map(function (q, i) {
      var inner = '';
      if (q.type === 'scale') {
        var plabs = qLabels(q), pmx = qMax(q), popts = [];
        for (var pn = pmx; pn >= 1; pn--) {
          popts.push('<label class="scale-opt" data-sq="' + q.id + '" data-val="' + pn + '">' +
            '<input type="radio" name="' + q.id + '" value="' + pn + '">' +
            '<span class="num">' + pn + '</span><span>' + esc(plabs[pn - 1]) + '</span></label>');
        }
        inner = '<div class="scale-opts">' + popts.join('') + '</div>';
      } else if (q.type === 'yesno') {
        inner = '<div class="scale-opts">' + [['yes', 'نعم'], ['no', 'لا']].map(function (o) {
          return '<label class="scale-opt" data-sq="' + q.id + '" data-val="' + o[0] + '">' +
            '<input type="radio" name="' + q.id + '" value="' + o[0] + '"><span>' + esc(o[1]) + '</span></label>';
        }).join('') + '</div>';
      } else if (q.type === 'choice') {
        inner = (q.options || []).map(function (o) {
          return '<label class="opt-line" data-sq="' + q.id + '" data-val="' + esc(o) + '">' +
            '<input type="radio" name="' + q.id + '" value="' + esc(o) + '">' + esc(o) + '</label>';
        }).join('');
      } else {
        inner = '<textarea data-text="' + q.id + '" placeholder="اكتب إجابتك هنا"></textarea>';
      }
      return '<div class="q-block"><div class="q-text">' + (i + 1) + '. ' + esc(q.text) +
        (q.required ? ' <span class="req">*</span>' : '') + '</div>' + inner + '</div>';
    }).join('');

    app().innerHTML = '<div class="pub-wrap">' +
      '<div class="pub-head"><div class="brand-mark"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3.5h6a1 1 0 0 1 1 1V6H8V4.5a1 1 0 0 1 1-1z"/><path d="M8 5H6.5A2.5 2.5 0 0 0 4 7.5v11A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 17.5 5H16"/><path d="m8.6 13.6 2.4 2.4 4.4-4.6"/></svg></div>' +
        '<h1>' + esc(survey.title) + '</h1>' +
        '<p class="hint">' + esc(survey.sv_standards ? survey.sv_standards.name : '') + '</p>' +
      '</div>' +
      (survey.description ? '<div class="pub-card"><p style="margin:0">' + esc(survey.description) + '</p></div>' : '') +
      (session ? '<div class="card no-print"><p class="hint" style="margin:0">أنت تشاهد الاستبيان بحساب ' +
        esc(roleLabel(staff ? staff.role : '')) + ' — الإجابات المرسلة هنا تُحسب ضمن النتائج.</p></div>' : '') +
      '<form id="pub-form">' +
        '<div class="pub-card" id="pub-qs">' + qHtml + '</div>' +
        '<div id="pub-err" class="alert" style="display:none"></div>' +
        '<button class="btn gold block" type="submit" id="pub-submit">إرسال الإجابات</button>' +
        '<p class="hint" style="text-align:center;margin-top:12px">إجاباتك تُحفظ دون تسجيل اسمك.</p>' +
      '</form></div>';

    Array.prototype.forEach.call(document.querySelectorAll('[data-sq]'), function (lbl) {
      lbl.addEventListener('click', function () {
        var q = lbl.getAttribute('data-sq');
        Array.prototype.forEach.call(document.querySelectorAll('[data-sq="' + q + '"]'), function (x) { x.classList.remove('sel'); });
        lbl.classList.add('sel');
        answers[q] = lbl.getAttribute('data-val');
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-text]'), function (t) {
      t.addEventListener('input', function () { answers[t.getAttribute('data-text')] = t.value; });
    });

    document.getElementById('pub-form').onsubmit = async function (ev) {
      ev.preventDefault();
      var err = document.getElementById('pub-err');
      var missing = qs.filter(function (q) {
        return q.required && (answers[q.id] === undefined || String(answers[q.id]).trim() === '');
      });
      if (missing.length) {
        err.textContent = 'من فضلك أجب عن كل الأسئلة المطلوبة (عددها ' + missing.length + ').';
        err.style.display = 'block';
        return;
      }
      var btn = document.getElementById('pub-submit');
      btn.disabled = true; btn.textContent = 'جارٍ الإرسال…';
      try {
        await rest('sv_responses', {
          method: 'POST',
          body: { survey_id: survey.id, answers: answers },
          prefer: 'return=minimal',
          anon: !session
        });
        location.hash = '/thanks';
      } catch (e) {
        err.textContent = 'تعذر إرسال الإجابات: ' + e.message;
        err.style.display = 'block';
        btn.disabled = false; btn.textContent = 'إرسال الإجابات';
      }
    };
  }

  function renderThanks() {
    app().innerHTML = '<div class="pub-wrap"><div class="card thanks">' +
      '<div class="tick">✓</div>' +
      '<h2>تم إرسال إجاباتك بنجاح</h2>' +
      '<p class="hint">شكراً لمشاركتك. تم تسجيل إجاباتك دون بيانات شخصية.</p>' +
      '</div></div>';
  }

  /* ---------------- set password (public token link) ---------------- */
  var PW_REASON = {
    not_found: 'اللينك غير صحيح. اطلب لينك جديد من مدير وحدة الاستبيانات.',
    used: 'اللينك ده مستخدم بالفعل. لو محتاج تدخل، اطلب لينك جديد من مدير الوحدة.',
    expired: 'اللينك انتهت صلاحيته (7 أيام). اطلب لينك جديد من مدير الوحدة.',
    weak: 'كلمة المرور قصيرة — 8 أحرف على الأقل.',
    mismatch: 'كلمتا المرور غير متطابقتين.',
    error: 'تعذر التحقق من اللينك. جرّب تاني، ولو المشكلة مستمرة اطلب لينك جديد.'
  };

  function pwShell(inner) {
    app().innerHTML = '<div class="pub-wrap"><div class="card" style="max-width:520px;margin:0 auto">' + inner + '</div></div>';
  }

  async function renderSetPassword(tok) {
    loading('جارٍ التحقق من اللينك…');
    var info = null;
    try {
      info = await rest('rpc/sv_pw_token_info', { method: 'POST', body: { p_token: tok }, anon: true });
    } catch (e) { info = { ok: false, reason: 'error' }; }
    if (!info || !info.ok) {
      pwShell('<h1 style="font-size:1.25rem;margin-bottom:10px">تعيين كلمة المرور</h1>' +
        '<div class="alert">' + esc(PW_REASON[(info && info.reason) || 'error'] || PW_REASON.error) + '</div>' +
        '<div class="btn-row" style="margin-top:16px"><a class="btn ghost" href="#/login">صفحة الدخول</a></div>');
      return;
    }
    pwShell('<h1 style="font-size:1.25rem;margin-bottom:6px">تعيين كلمة المرور</h1>' +
      '<p class="hint" style="margin-bottom:14px">العضو: ' + esc(info.display_name || info.username) +
        ' — اسم المستخدم: <span class="mono">' + esc(info.username) + '</span></p>' +
      '<div id="pw-err" class="alert" style="display:none"></div>' +
      '<form id="pw-form">' +
        '<label class="field"><span class="lbl">كلمة المرور الجديدة</span>' +
          '<input type="password" id="pw1" autocomplete="new-password" placeholder="8 أحرف على الأقل"></label>' +
        '<label class="field"><span class="lbl">تأكيد كلمة المرور</span>' +
          '<input type="password" id="pw2" autocomplete="new-password" placeholder="اكتبها مرة تانية"></label>' +
        '<button class="btn gold block" type="submit" id="pw-go">حفظ كلمة المرور</button>' +
      '</form>' +
      '<div class="hint" style="margin-top:12px">اللينك صالح مرة واحدة، وبحد أقصى حتى ' + esc(fmtDate(info.expires_at)) + '.</div>');
    var err = document.getElementById('pw-err');
    document.getElementById('pw-form').onsubmit = async function (ev) {
      ev.preventDefault();
      var p1 = document.getElementById('pw1').value;
      var p2 = document.getElementById('pw2').value;
      var go = document.getElementById('pw-go');
      err.style.display = 'none';
      if (p1.length < 8) { err.textContent = PW_REASON.weak; err.style.display = 'block'; return; }
      if (p1 !== p2) { err.textContent = PW_REASON.mismatch; err.style.display = 'block'; return; }
      go.disabled = true; go.textContent = 'جارٍ الحفظ…';
      try {
        var res = await rest('rpc/sv_pw_token_redeem', { method: 'POST', body: { p_token: tok, p_password: p1 }, anon: true });
        if (!res || !res.ok) {
          err.textContent = PW_REASON[(res && res.reason) || 'error'] || PW_REASON.error;
          err.style.display = 'block';
          go.disabled = false; go.textContent = 'حفظ كلمة المرور';
          return;
        }
        pwShell('<div class="tick">✓</div>' +
          '<h2 style="text-align:center;margin-bottom:8px">تم تعيين كلمة المرور</h2>' +
          '<p class="hint" style="text-align:center">ادخل الآن باسم المستخدم <span class="mono">' + esc(info.username) +
            '</span> وكلمة المرور الجديدة. اللينك ده ما بقاش صالح.</p>' +
          '<div class="btn-row" style="justify-content:center;margin-top:16px"><a class="btn gold" href="#/login">الدخول الآن</a></div>');
      } catch (e) {
        err.textContent = 'تعذر الحفظ: ' + e.message;
        err.style.display = 'block';
        go.disabled = false; go.textContent = 'حفظ كلمة المرور';
      }
    };
  }

  /* ---------------- word export ---------------- */
  function saveBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 4000);
  }

  function wordDate() {
    try { return new Date().toLocaleDateString('ar-EG-u-nu-latn', { dateStyle: 'long' }); } catch (e) { return ''; }
  }

  function surveyWordFallback(survey, stdName, fname) {
    var qs = survey.questions || [];
    var rows = qs.map(function (q, i) {
      var ans;
      if (q.type === 'scale') {
        var labs = qLabels(q), mx = qMax(q), cells = [];
        for (var n = mx; n >= 1; n--) cells.push('☐ ' + labs[n - 1]);
        ans = cells.join('&nbsp;&nbsp;&nbsp;&nbsp;');
      } else if (q.type === 'yesno') {
        ans = '☐ نعم&nbsp;&nbsp;&nbsp;&nbsp;☐ لا';
      } else if (q.type === 'choice') {
        ans = (q.options || []).map(function (o) { return '☐ ' + esc(o); }).join('<br>');
      } else {
        ans = '________________________________________';
      }
      return '<p style="margin:12pt 0 4pt"><b>' + (i + 1) + '. ' + esc(q.text || '') + '</b>' +
        (q.axis ? ' <span style="color:#8a6d1f;font-size:9pt">[' + esc(q.axis) + ']</span>' : '') + '</p>' +
        '<p style="margin:0 0 10pt;color:#333">' + ans + '</p>';
    }).join('');
    var html = '<html dir="rtl"><head><meta charset="utf-8"><style>' +
      'body{font-family:Arial,sans-serif;direction:rtl}' +
      'h1{color:#12304f;font-size:18pt;margin:0 0 4pt}' +
      '.meta{color:#555;font-size:10pt;margin-bottom:12pt}' +
      '</style></head><body>' +
      '<div style="color:#12304f;font-weight:bold">' + DOC_UNIT + '</div>' +
      '<div style="color:#555;font-size:10pt">' + DOC_COLLEGE + '</div>' +
      '<h1>' + esc(survey.title || 'بدون عنوان') + '</h1>' +
      '<div class="meta">' + esc(stdName || '') + ' · ' + qs.length + ' سؤال · ' + wordDate() + '</div><hr>' +
      rows + '</body></html>';
    saveBlob(new Blob(['\ufeff' + html], { type: 'application/msword' }), fname.replace(/\.docx$/, '.doc'));
  }

  function surveyWordDocx(survey, stdName) {
    var D = window.docx;
    var qs = survey.questions || [];
    var CH = [];
    var NAVY = '12304F', GOLD = '9A7612', GREY = '555F6B', DARK = '1B222B';
    function P(text, o) {
      o = o || {};
      var para = {
        bidirectional: true,
        alignment: o.center ? D.AlignmentType.CENTER : D.AlignmentType.RIGHT,
        spacing: { before: o.before || 0, after: o.after === undefined ? 60 : o.after, line: 300 },
        children: [new D.TextRun({
          text: text || '', bold: !!o.bold, size: Math.round((o.size || 11) * 2),
          color: o.color || DARK, rightToLeft: true, font: 'Arial'
        })]
      };
      if (o.shade) para.shading = { type: D.ShadingType.CLEAR, fill: o.shade };
      if (o.border) para.border = { bottom: { style: D.BorderStyle.SINGLE, size: 6, space: 1, color: o.border } };
      return new D.Paragraph(para);
    }
    CH.push(P(DOC_UNIT, { center: true, bold: true, size: 12.5, color: NAVY, after: 20 }));
    CH.push(P(DOC_COLLEGE, { center: true, size: 10.5, color: GREY, after: 200 }));
    CH.push(P(survey.title || 'بدون عنوان', { center: true, bold: true, size: 19, color: NAVY, after: 60 }));
    if (stdName) CH.push(P(stdName, { center: true, bold: true, size: 12, color: GOLD, after: 40 }));
    CH.push(P(qs.length + ' سؤالاً · ' + wordDate(), { center: true, size: 10, color: GREY, after: 60 }));
    CH.push(P('', { border: 'D6DEE7', after: 140 }));
    if (survey.description) CH.push(P(survey.description, { size: 9.5, color: GREY, after: 160 }));
    var lastAxis = null;
    qs.forEach(function (q, i) {
      if (q.axis && q.axis !== lastAxis) {
        lastAxis = q.axis;
        CH.push(P('  ' + q.axis, { bold: true, size: 12, color: NAVY, shade: 'EEF3F9', before: 160, after: 90 }));
      }
      CH.push(P((i + 1) + '. ' + (q.text || '') + (q.required === false ? '  (اختياري)' : ''), { bold: true, size: 11.5, before: 80, after: 40 }));
      if (q.type === 'scale') {
        var labs = qLabels(q), mx = qMax(q), cells = [];
        for (var n = mx; n >= 1; n--) cells.push('☐ ' + labs[n - 1]);
        CH.push(P(cells.join('     '), { size: 10.5, color: GREY, after: 100 }));
      } else if (q.type === 'yesno') {
        CH.push(P('☐ نعم     ☐ لا', { size: 10.5, color: GREY, after: 100 }));
      } else if (q.type === 'choice') {
        var opts = q.options || [];
        opts.forEach(function (o, k) { CH.push(P('☐   ' + o, { size: 10.5, after: k === opts.length - 1 ? 100 : 20 })); });
      } else {
        for (var t = 0; t < 3; t++) CH.push(P('', { border: 'C9D3DE', after: 90 }));
      }
    });
    CH.push(P('', { border: 'D6DEE7', before: 120, after: 60 }));
    CH.push(P(DOC_UNIT + ' — ' + DOC_COLLEGE, { center: true, size: 9, color: GREY }));
    var doc = new D.Document({
      sections: [{
        properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } },
        children: CH
      }]
    });
    return D.Packer.toBlob(doc);
  }

  function downloadSurveyWord(survey, stdName) {
    var fname = safeName(survey.title) + ' - الاستبيان.docx';
    if (!window.docx || !window.docx.Packer) {
      surveyWordFallback(survey, stdName, fname);
      return null;
    }
    return surveyWordDocx(survey, stdName).then(function (blob) { saveBlob(blob, fname); });
  }

  /* ---------------- router ---------------- */
  async function route() {
    var hash = location.hash.replace(/^#/, '');
    var parts = hash.split('/').filter(Boolean);

    if (parts[0] === 's' && parts[1]) { renderParticipant(parts[1]); return; }
    if (parts[0] === 'thanks') { renderThanks(); return; }
    if (parts[0] === 'set-password') { renderSetPassword(parts[1] || ''); return; }

    if (!session) { renderLogin(); return; }
    if (!staff) {
      loading();
      try {
        var sub = jwtSub();
        if (!sub) { setSession(null); renderLogin('انتهت الجلسة، من فضلك ادخل مرة أخرى'); return; }
        var rows = await rest('sv_staff?select=id,username,display_name,role,standard_id&id=eq.' + sub);
        if (!rows || !rows.length) { setSession(null); renderLogin('الحساب غير مربوط بفريق الوحدة'); return; }
        staff = rows[0];
      } catch (e) { setSession(null); renderLogin('انتهت الجلسة، من فضلك ادخل مرة أخرى'); return; }
    }
    if (parts[0] === 'login') { location.hash = '/'; return; }
    if (parts[0] === 'survey' && parts[1]) {
      if (parts[2] === 'edit') renderEditor(parts[1]);
      else renderAnalysis(parts[1]);
      return;
    }
    if (parts[0] === 'new') { renderEditor(null); return; }
    if (parts[0] === 'account') { renderAccount(); return; }
    if (parts[0] === 'standards') { renderStandards(); return; }
    if (parts[0] === 'staff') { renderStaff(); return; }
    if (parts[0] === 'surveys') { renderDashboard(); return; }
    renderDashboard();
  }

  window.addEventListener('error', function (e) {
    try { toast('خطأ غير متوقع: ' + ((e && e.message) || '')); } catch (x) { /* ignore */ }
  });
  window.addEventListener('unhandledrejection', function (e) {
    try {
      var m = e && e.reason ? (e.reason.message || e.reason) : '';
      if (m) toast('خطأ غير متوقع: ' + m);
    } catch (x) { /* ignore */ }
  });

  window.addEventListener('hashchange', function () { window.scrollTo(0, 0); route(); });
  window.addEventListener('DOMContentLoaded', function () {
    if (!location.hash) location.hash = '/';
    route();
  });
})();
