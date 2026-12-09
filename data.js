/* HelpLink — демо-дані, збереження в localStorage, допоміжні функції */
'use strict';

(function () {
  const KEYS = {
    ads: 'helplink_ads_v2',
    users: 'helplink_users_v2',
    session: 'helplink_session_v2',
    settings: 'helplink_settings_v2'
  };

  const HOUR = 3600 * 1000;

  /* Демо-оголошення (координати — реальні вулиці Києва) */
  function makeDemoAds() {
    const now = Date.now();
    const raw = [
      ['food', 'pecherskyi', 'вул. Лютеранська', '10', 50.4462, 30.5287, 'Купити ліки для бабусі',
        'Бабуся (82 роки) після операції і не може сама вийти з дому.',
        'Купити ліки за рецептом в аптеці (рецепт і гроші дамо) та принести на 3 поверх.', 'Олена', 'open', 2],
      ['home', 'obolonskyi', 'просп. Оболонський', '22', 50.5108, 30.4983, 'Винести стару шафу',
        'Замінюємо меблі, а сил винести стару шафу немає.',
        'Потрібні 2 людини, щоб винести шафу з 4 поверху (без ліфта) до контейнера.', 'Андрій', 'open', 5],
      ['pets', 'sviatoshynskyi', 'вул. Якуба Коласа', '15', 50.4566, 30.3655, 'Вигуляти собаку, поки я в лікарні',
        'Лягаю в лікарню на тиждень, а мій пес Бублик залишається вдома.',
        'Вигулювати собаку двічі на день (ранок і вечір) протягом 7 днів. Ключ залишу сусідці.', 'Марина', 'open', 8],
      ['tech', 'darnytskyi', 'Харківське шосе', '50', 50.4185, 30.6450, 'Налаштувати смартфон для дідуся',
        'Дідусь отримав новий телефон, але не знає, як ним користуватися.',
        'Встановити Viber, додати контакти родини і показати, як робити відеодзвінки.', 'Іван', 'progress', 20],
      ['volunteer', 'shevchenkivskyi', 'вул. Богдана Хмельницького', '30', 50.4470, 30.5085, 'Сортування теплих речей',
        'Шкільний волонтерський штаб зібрав багато теплих речей для переселенців.',
        'Допомогти розсортувати й запакувати речі в суботу з 10:00 до 14:00.', 'Волонтерський штаб', 'open', 26],
      ['food', 'desnianskyi', 'вул. Закревського', '19', 50.5145, 30.6175, 'Приносити продукти раз на тиждень',
        'Літня пара, обом важко ходити до магазину взимку.',
        'Раз на тиждень купувати хліб, молоко, крупи та овочі (гроші віддаємо одразу).', 'Ніна Петрівна', 'open', 30],
      ['home', 'holosiivskyi', 'вул. Васильківська', '14', 50.3935, 30.4880, 'Повісити полиці на кухні',
        'Купили полиці, але немає інструментів і досвіду.',
        'Просвердлити стіну і закріпити 2 полиці. Дюбелі є, бажано мати свій дриль.', 'Світлана', 'open', 44],
      ['tech', 'solomianskyi', 'вул. Гарматна', '4', 50.4405, 30.4545, 'Не вмикається ноутбук',
        'Ноутбук потрібен дитині для дистанційного навчання, а він раптом перестав вмикатися.',
        'Подивитися, у чому причина: батарея, зарядка чи щось інше. Підкажіть, що робити далі.', 'Тарас', 'open', 50],
      ['pets', 'podilskyi', 'вул. Сагайдачного', '8', 50.4628, 30.5195, 'Знайшли кошеня біля під’їзду',
        'Маленьке руде кошеня мерзло біля під’їзду. Зараз у нас, але є алергія.',
        'Шукаємо, хто тимчасово прихистить кошеня на 1–2 тижні, поки знайдемо господаря.', 'Дарина', 'open', 60],
      ['other', 'dniprovskyi', 'бульв. Перова', '10', 50.4565, 30.5985, 'Супровід до поліклініки',
        'Пенсіонерці важко самій дістатися до лікаря на прийом.',
        'Супроводити до поліклініки у вівторок о 9:00 і назад (близько 2 годин).', 'Галина', 'open', 72],
      ['volunteer', 'obolonskyi', 'вул. Прирічна', '3', 50.5050, 30.5160, 'Прибирання набережної',
        'Після зими на набережній багато сміття.',
        'Зібратися командою і прибрати набережну. Рукавички й мішки видамо.', 'Еко-клуб школи', 'done', 120]
    ];
    return raw.map(function (r, i) {
      return {
        id: 'demo_' + (i + 1),
        cat: r[0], district: r[1], street: r[2], house: r[3], lat: r[4], lng: r[5],
        title: r[6], desc: r[7], task: r[8], authorName: r[9], status: r[10],
        authorId: 'demo_author_' + (i + 1),
        helperId: r[10] === 'progress' ? 'demo_helper' : null,
        helperName: r[10] === 'progress' ? 'Максим (10-Б)' : null,
        contact: '', photo: '',
        createdAt: now - r[11] * HOUR
      };
    });
  }

  function read(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  function str(v, max) { return String(v == null ? '' : v).slice(0, max || 500); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }

  function isSafeImg(src) {
    return typeof src === 'string' && (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src) || /^https?:\/\//i.test(src));
  }

  /* Приводимо оголошення до безпечного формату (наприклад, після імпорту) */
  function normalizeAd(a) {
    a = a || {};
    const cats = window.CATEGORIES.map(function (c) { return c.id; });
    const dists = window.DISTRICTS.map(function (d) { return d.id; });
    return {
      id: str(a.id || ('ad_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)), 60),
      title: str(a.title, 80), desc: str(a.desc, 500), task: str(a.task, 500),
      cat: cats.indexOf(a.cat) >= 0 ? a.cat : 'other',
      district: dists.indexOf(a.district) >= 0 ? a.district : dists[0],
      street: str(a.street, 80), house: str(a.house, 15), contact: str(a.contact, 60),
      photo: isSafeImg(a.photo) ? a.photo : '',
      lat: num(a.lat), lng: num(a.lng),
      authorId: str(a.authorId, 60), authorName: str(a.authorName, 40),
      status: ['open', 'progress', 'done'].indexOf(a.status) >= 0 ? a.status : 'open',
      helperId: a.helperId ? str(a.helperId, 60) : null,
      helperName: a.helperName ? str(a.helperName, 40) : null,
      createdAt: num(a.createdAt) || Date.now()
    };
  }

  const DEFAULT_SETTINGS = {
    lang: 'uk',
    theme: (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light',
    accent: 'violet',
    font: 'medium',
    voice: false,
    rate: 1,
    installDismissed: false
  };

  window.Store = {
    loadAds: function () {
      const a = read(KEYS.ads, null);
      if (Array.isArray(a)) return a.map(normalizeAd);
      const demo = makeDemoAds();
      write(KEYS.ads, demo);
      return demo;
    },
    saveAds: function (ads) { return write(KEYS.ads, ads); },
    demoAds: makeDemoAds,
    loadUsers: function () { const u = read(KEYS.users, []); return Array.isArray(u) ? u : []; },
    saveUsers: function (u) { return write(KEYS.users, u); },
    loadSession: function () {
      const s = read(KEYS.session, null);
      return s && typeof s === 'object' ? { userId: s.userId || null, admin: !!s.admin } : { userId: null, admin: false };
    },
    saveSession: function (s) { return write(KEYS.session, s); },
    loadSettings: function () { return Object.assign({}, DEFAULT_SETTINGS, read(KEYS.settings, {})); },
    saveSettings: function (s) { return write(KEYS.settings, s); }
  };

  window.Util = { normalizeAd: normalizeAd, isSafeImg: isSafeImg };

  /* Зменшення фото перед збереженням, щоб влізло в localStorage */
  window.Util.shrinkImage = function (file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        const img = new Image();
        img.onerror = reject;
        img.onload = function () {
          const k = Math.min(1, 900 / Math.max(img.width, img.height));
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.width * k);
          cv.height = Math.round(img.height * k);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          let q = 0.78, url = cv.toDataURL('image/jpeg', q);
          while (url.length > 220000 && q > 0.35) { q -= 0.1; url = cv.toDataURL('image/jpeg', q); }
          resolve(url);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  };

  /* SHA-256 (чистий JS — працює і з file://, і з http). Використовується для пароля адміна,
     щоб пароль не лежав у коді відкритим текстом. Це навчальний захист, не банківський. */
  window.Util.sha256 = function (text) {
    const bytes = new TextEncoder().encode(text);
    const H = [], K = [];
    let n = 2, found = 0;
    const frac = function (x) { return ((x - Math.floor(x)) * 4294967296) >>> 0; };
    while (found < 64) {
      let prime = true;
      for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
      if (prime) {
        if (found < 8) H[found] = frac(Math.pow(n, 1 / 2));
        K[found] = frac(Math.cbrt(n));
        found++;
      }
      n++;
    }
    const len = bytes.length;
    const total = Math.ceil((len + 9) / 64) * 64;
    const m = new Uint8Array(total);
    m.set(bytes);
    m[len] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(total - 4, (len * 8) >>> 0);
    dv.setUint32(total - 8, Math.floor(len / 536870912));
    const w = new Uint32Array(64);
    const ror = function (x, r) { return (x >>> r) | (x << (32 - r)); };
    for (let i = 0; i < total; i += 64) {
      for (let j = 0; j < 16; j++) w[j] = dv.getUint32(i + j * 4);
      for (let j = 16; j < 64; j++) {
        const s0 = ror(w[j - 15], 7) ^ ror(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        const s1 = ror(w[j - 2], 17) ^ ror(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], hh = H[7];
      for (let j = 0; j < 64; j++) {
        const S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (hh + S1 + ch + K[j] + w[j]) >>> 0;
        const S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + hh) >>> 0;
    }
    return H.map(function (x) { return x.toString(16).padStart(8, '0'); }).join('');
  };
})();
