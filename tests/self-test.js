(() => {
  'use strict';

  const CARD_W = 1000;
  const CARD_H = 600;
  const FONT = '"Segoe UI", Arial, "DejaVu Sans", sans-serif';
  const FIELDS = ['name', 'position', 'company', 'phone', 'email'];
  const FIELD_LABELS = { name: 'Имя', position: 'Должность', company: 'Компания', phone: 'Телефон', email: 'Email' };
  const TEXT_THRESHOLD = 0.9;

  const frame = document.getElementById('appFrame');
  const runBtn = document.getElementById('runBtn');
  const modeSelect = document.getElementById('modeSelect');
  const statusText = document.getElementById('statusText');
  const progressBar = document.getElementById('progressBar');
  const summary = document.getElementById('summary');
  const resultsPanel = document.getElementById('resultsPanel');
  const resultsBody = document.getElementById('resultsBody');

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function waitFor(check, timeout, label) {
    const started = performance.now();
    return new Promise((resolve, reject) => {
      const tick = () => {
        let ok = false;
        try {
          ok = Boolean(check());
        } catch (error) {
          ok = false;
        }
        if (ok) {
          resolve();
          return;
        }
        if (performance.now() - started > timeout) {
          reject(new Error('Таймаут ожидания: ' + (label || 'условие')));
          return;
        }
        setTimeout(tick, 40);
      };
      tick();
    });
  }

  function hashString(value) {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i += 1) {
      hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
    }
    return hash >>> 0;
  }

  function mulberry32(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6D2B79F5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(value) {
    return value < 0 ? 0 : value > 255 ? 255 : value;
  }

  function makeCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function cloneCanvas(source) {
    const canvas = makeCanvas(source.width, source.height);
    canvas.getContext('2d').drawImage(source, 0, 0);
    return canvas;
  }

  function fill(ctx, color) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  }

  function text(ctx, value, x, y, options = {}) {
    ctx.save();
    ctx.fillStyle = options.color || '#171717';
    ctx.textAlign = options.align || 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `${options.weight || 400} ${options.size || 24}px ${FONT}`;
    ctx.fillText(value, x, y);
    ctx.restore();
  }

  const CARDS = [
    {
      id: 'standard',
      title: 'Стандартная визитка',
      expected: {
        name: 'Анна Соколова',
        position: 'Продуктовый дизайнер',
        company: 'CARD STUDIO',
        phone: '+7 999 123-45-67',
        email: 'anna@card.studio',
      },
      draw(ctx) {
        fill(ctx, '#ffffff');
        ctx.fillStyle = '#f97316';
        ctx.fillRect(0, 0, 18, CARD_H);
        text(ctx, 'Анна Соколова', 70, 150, { size: 48, weight: 700 });
        text(ctx, 'Продуктовый дизайнер', 70, 212, { size: 30 });
        text(ctx, 'CARD STUDIO', 70, 262, { size: 28, weight: 700, color: '#0f766e' });
        text(ctx, '+7 999 123-45-67', 70, 392, { size: 26 });
        text(ctx, 'anna@card.studio', 70, 442, { size: 26 });
        text(ctx, 'card.studio', 70, 492, { size: 26, color: '#334155' });
      },
    },
    {
      id: 'two-column',
      title: 'Две колонки',
      expected: {
        name: 'Мария Иванова',
        position: 'Арт-директор',
        company: 'STUDIO EXAMPLE',
        phone: '+7 921 777-88-99',
        email: 'maria@studio-example.ru',
      },
      draw(ctx) {
        fill(ctx, '#ffffff');
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(60, 300, 880, 2);
        text(ctx, 'Мария Иванова', 60, 140, { size: 44, weight: 700 });
        text(ctx, 'Арт-директор', 60, 198, { size: 28 });
        text(ctx, 'STUDIO EXAMPLE', 60, 370, { size: 28, weight: 700, color: '#1d4ed8' });
        text(ctx, '+7 921 777-88-99', 570, 140, { size: 26 });
        text(ctx, 'maria@studio-example.ru', 570, 196, { size: 26 });
        text(ctx, 'studio-example.ru', 570, 252, { size: 26, color: '#334155' });
        text(ctx, 'Санкт-Петербург', 570, 370, { size: 24, color: '#475569' });
      },
    },
    {
      id: 'dark-bg',
      title: 'Тёмный фон, светлый текст',
      expected: {
        name: 'Иван Петров',
        position: 'Ведущий инженер-программист',
        company: 'ООО «Ромашка»',
        phone: '+7 495 123-45-67',
        email: 'ivan.petrov@romashka.ru',
      },
      draw(ctx) {
        fill(ctx, '#17324f');
        text(ctx, 'Иван Петров', 70, 145, { size: 48, weight: 700, color: '#f8fafc' });
        text(ctx, 'Ведущий инженер-программист', 70, 205, { size: 28, color: '#dbeafe' });
        text(ctx, 'ООО «Ромашка»', 70, 258, { size: 28, weight: 700, color: '#fbbf24' });
        text(ctx, '+7 495 123-45-67', 70, 385, { size: 26, color: '#f8fafc' });
        text(ctx, 'ivan.petrov@romashka.ru', 70, 435, { size: 26, color: '#f8fafc' });
        text(ctx, 'www.romashka.ru', 70, 485, { size: 26, color: '#cbd5e1' });
      },
    },
    {
      id: 'no-name',
      title: 'Без имени (только должность/компания)',
      expected: {
        name: '',
        position: 'Директор',
        company: 'АНО «Развитие»',
        phone: '+7 812 555-11-22',
        email: 'info@razvitie.org',
      },
      draw(ctx) {
        fill(ctx, '#ffffff');
        ctx.fillStyle = '#0f766e';
        ctx.fillRect(60, 55, 90, 8);
        text(ctx, 'АНО «Развитие»', 60, 150, { size: 42, weight: 700 });
        text(ctx, 'Директор', 60, 215, { size: 30 });
        text(ctx, '+7 812 555-11-22', 60, 360, { size: 28 });
        text(ctx, 'info@razvitie.org', 60, 412, { size: 28 });
        text(ctx, 'razvitie.org', 60, 464, { size: 28, color: '#334155' });
      },
    },
    {
      id: 'site-top',
      title: 'Сайт сверху без подписи',
      expected: {
        name: 'Мария Иванова',
        position: 'Продуктовый дизайнер',
        company: 'CARD STUDIO',
        phone: '+7 999 123-45-67',
        email: 'maria@card.studio',
      },
      draw(ctx) {
        fill(ctx, '#f5f1e8');
        text(ctx, 'www.studio-example.ru', 60, 68, { size: 24, color: '#555555' });
        text(ctx, 'Мария Иванова', 60, 190, { size: 46, weight: 700 });
        text(ctx, 'Продуктовый дизайнер', 60, 250, { size: 30 });
        text(ctx, 'CARD STUDIO', 60, 302, { size: 28, weight: 700, color: '#b45309' });
        text(ctx, '+7 999 123-45-67', 60, 430, { size: 26 });
        text(ctx, 'maria@card.studio', 60, 480, { size: 26 });
      },
    },
    {
      id: 'address',
      title: 'Адрес и компания без юр. формы',
      expected: {
        name: 'Мария Иванова',
        position: 'Менеджер по продажам',
        company: 'Северный Ветер',
        phone: '+7 911 222-33-44',
        email: 'm.ivanova@sever-wind.ru',
      },
      draw(ctx) {
        fill(ctx, '#ffffff');
        text(ctx, 'Мария Иванова', 60, 115, { size: 44, weight: 700 });
        text(ctx, 'Менеджер по продажам', 60, 172, { size: 28 });
        text(ctx, 'Северный Ветер', 60, 224, { size: 28, weight: 700, color: '#1d4ed8' });
        text(ctx, 'г. Санкт-Петербург, Невский пр-т, д. 10, офис 5', 60, 282, { size: 20, color: '#444444' });
        text(ctx, '+7 911 222-33-44', 60, 392, { size: 26 });
        text(ctx, 'm.ivanova@sever-wind.ru', 60, 442, { size: 26 });
      },
    },
    {
      id: 'initials',
      title: 'Имя с инициалами',
      expected: {
        name: 'А.Д. Панферов',
        position: 'Преподаватель',
        company: 'МГТУ',
        phone: '+7 999 123-45-67',
        email: 'a.panferov@mgtu.ru',
      },
      draw(ctx) {
        fill(ctx, '#ffffff');
        ctx.fillStyle = '#1e3a8a';
        ctx.fillRect(0, 0, CARD_W, 14);
        text(ctx, 'А.Д. Панферов', 70, 150, { size: 48, weight: 700 });
        text(ctx, 'Преподаватель', 70, 212, { size: 30 });
        text(ctx, 'МГТУ', 70, 264, { size: 30, weight: 700, color: '#1e3a8a' });
        text(ctx, '+7 999 123-45-67', 70, 392, { size: 26 });
        text(ctx, 'a.panferov@mgtu.ru', 70, 442, { size: 26 });
      },
    },
    {
      id: 'labeled',
      title: 'Визитка с подписями полей',
      expected: {
        name: 'Анна Соколова',
        position: 'Продуктовый дизайнер',
        company: 'ООО «Ромашка»',
        phone: '+7 495 123-45-67',
        email: 'anna@romashka.ru',
      },
      draw(ctx) {
        fill(ctx, '#ffffff');
        text(ctx, 'ФИО: Анна Соколова', 60, 125, { size: 38, weight: 700 });
        text(ctx, 'Должность: Продуктовый дизайнер', 60, 190, { size: 28 });
        text(ctx, 'Компания: ООО «Ромашка»', 60, 242, { size: 28 });
        text(ctx, 'Телефон: +7 495 123-45-67', 60, 330, { size: 26 });
        text(ctx, 'E-mail: anna@romashka.ru', 60, 382, { size: 26 });
        text(ctx, 'Сайт: romashka.ru', 60, 434, { size: 26, color: '#334155' });
      },
    },
    {
      id: 'english',
      title: 'Латинские имя и должность',
      expected: {
        name: 'Anna Sokolova',
        position: 'Product Designer',
        company: 'Card Studio',
        phone: '+7 999 123-45-67',
        email: 'anna@card.studio',
      },
      draw(ctx) {
        fill(ctx, '#ffffff');
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(0, 0, 18, CARD_H);
        text(ctx, 'Anna Sokolova', 70, 150, { size: 48, weight: 700 });
        text(ctx, 'Product Designer', 70, 212, { size: 30 });
        text(ctx, 'Card Studio', 70, 262, { size: 28, weight: 700, color: '#2563eb' });
        text(ctx, '+7 999 123-45-67', 70, 392, { size: 26 });
        text(ctx, 'anna@card.studio', 70, 442, { size: 26 });
      },
    },
  ];

  function drawTable(ctx, width, height, rng) {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#b7ad9e');
    gradient.addColorStop(1, '#8b8275');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.globalAlpha = 0.06;
    for (let i = 0; i < 180; i += 1) {
      ctx.fillStyle = i % 2 ? '#000000' : '#ffffff';
      ctx.fillRect(rng() * width, rng() * height, 16 + rng() * 70, 1);
    }
    ctx.restore();
  }

  function rotateOnTable(base, angleDeg, rng) {
    const width = 1160;
    const height = 780;
    const out = makeCanvas(width, height);
    const ctx = out.getContext('2d');
    drawTable(ctx, width, height, rng);
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate((angleDeg * Math.PI) / 180);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetX = 6;
    ctx.shadowOffsetY = 12;
    ctx.drawImage(base, -CARD_W / 2, -CARD_H / 2);
    ctx.restore();
    return out;
  }

  function solveHomography(from, to) {
    const matrix = [];
    const rhs = [];
    for (let i = 0; i < 4; i += 1) {
      const [x, y] = from[i];
      const [u, v] = to[i];
      matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      rhs.push(u);
      matrix.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      rhs.push(v);
    }
    for (let col = 0; col < 8; col += 1) {
      let pivot = col;
      for (let row = col + 1; row < 8; row += 1) {
        if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) pivot = row;
      }
      if (Math.abs(matrix[pivot][col]) < 1e-10) return [1, 0, 0, 0, 1, 0, 0, 0];
      [matrix[col], matrix[pivot]] = [matrix[pivot], matrix[col]];
      [rhs[col], rhs[pivot]] = [rhs[pivot], rhs[col]];
      const divisor = matrix[col][col];
      for (let k = col; k < 8; k += 1) matrix[col][k] /= divisor;
      rhs[col] /= divisor;
      for (let row = 0; row < 8; row += 1) {
        if (row === col) continue;
        const factor = matrix[row][col];
        if (!factor) continue;
        for (let k = col; k < 8; k += 1) matrix[row][k] -= factor * matrix[col][k];
        rhs[row] -= factor * rhs[col];
      }
    }
    return rhs;
  }

  function warpInto(srcCanvas, dstCanvas, quad) {
    const srcW = srcCanvas.width;
    const srcH = srcCanvas.height;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;
    const dstW = dstCanvas.width;
    const dstH = dstCanvas.height;
    const dstCtx = dstCanvas.getContext('2d', { willReadFrequently: true });
    const dstImage = dstCtx.getImageData(0, 0, dstW, dstH);
    const dstData = dstImage.data;
    const homography = solveHomography(quad, [[0, 0], [srcW, 0], [srcW, srcH], [0, srcH]]);
    const xs = quad.map((point) => point[0]);
    const ys = quad.map((point) => point[1]);
    const minX = Math.max(0, Math.floor(Math.min(...xs)) - 1);
    const maxX = Math.min(dstW - 1, Math.ceil(Math.max(...xs)) + 1);
    const minY = Math.max(0, Math.floor(Math.min(...ys)) - 1);
    const maxY = Math.min(dstH - 1, Math.ceil(Math.max(...ys)) + 1);
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const denominator = homography[6] * x + homography[7] * y + 1;
        const u = (homography[0] * x + homography[1] * y + homography[2]) / denominator;
        const v = (homography[3] * x + homography[4] * y + homography[5]) / denominator;
        if (u < -0.5 || v < -0.5 || u > srcW - 0.5 || v > srcH - 0.5) continue;
        const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(u)));
        const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(v)));
        const x1 = Math.min(srcW - 1, x0 + 1);
        const y1 = Math.min(srcH - 1, y0 + 1);
        const fx = Math.max(0, Math.min(1, u - x0));
        const fy = Math.max(0, Math.min(1, v - y0));
        const i00 = (y0 * srcW + x0) * 4;
        const i10 = (y0 * srcW + x1) * 4;
        const i01 = (y1 * srcW + x0) * 4;
        const i11 = (y1 * srcW + x1) * 4;
        const di = (y * dstW + x) * 4;
        for (let c = 0; c < 3; c += 1) {
          const top = srcData[i00 + c] * (1 - fx) + srcData[i10 + c] * fx;
          const bottom = srcData[i01 + c] * (1 - fx) + srcData[i11 + c] * fx;
          dstData[di + c] = Math.round(top * (1 - fy) + bottom * fy);
        }
        dstData[di + 3] = 255;
      }
    }
    dstCtx.putImageData(dstImage, 0, 0);
  }

  function perspectiveOnTable(base, rng) {
    const width = 1160;
    const height = 780;
    const out = makeCanvas(width, height);
    const ctx = out.getContext('2d');
    drawTable(ctx, width, height, rng);
    const angle = ((rng() * 2 - 1) * 3 * Math.PI) / 180;
    const cx = width / 2 + (rng() - 0.5) * 16;
    const cy = height / 2 + (rng() - 0.5) * 12;
    const local = [
      [-468, -292],
      [478, -302],
      [506, 302],
      [-506, 290],
    ];
    const quad = local.map(([x, y]) => [
      cx + x * Math.cos(angle) - y * Math.sin(angle),
      cy + x * Math.sin(angle) + y * Math.cos(angle),
    ]);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.filter = 'blur(16px)';
    ctx.beginPath();
    ctx.moveTo(quad[0][0] + 6, quad[0][1] + 16);
    for (let i = 1; i < quad.length; i += 1) ctx.lineTo(quad[i][0] + 6, quad[i][1] + 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    warpInto(base, out, quad);
    return out;
  }

  function gaussianBlur(source, radius) {
    const out = makeCanvas(source.width, source.height);
    const ctx = out.getContext('2d');
    ctx.filter = `blur(${radius}px)`;
    ctx.drawImage(source, 0, 0);
    ctx.filter = 'none';
    return out;
  }

  function jpegRoundtrip(source, quality) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        const out = makeCanvas(source.width, source.height);
        out.getContext('2d').drawImage(image, 0, 0);
        resolve(out);
      };
      image.onerror = () => reject(new Error('Не удалось декодировать JPEG'));
      image.src = source.toDataURL('image/jpeg', quality);
    });
  }

  function downscaleUp(source, scale) {
    const smallW = Math.max(1, Math.round(source.width * scale));
    const smallH = Math.max(1, Math.round(source.height * scale));
    const small = makeCanvas(smallW, smallH);
    const smallCtx = small.getContext('2d');
    smallCtx.imageSmoothingEnabled = true;
    smallCtx.imageSmoothingQuality = 'high';
    smallCtx.drawImage(source, 0, 0, smallW, smallH);
    const out = makeCanvas(source.width, source.height);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, source.width, source.height);
    return out;
  }

  function gaussianRandom(rng) {
    return (rng() + rng() + rng() + rng() - 2) * 1.7;
  }

  function addNoise(canvas, sigma, rng) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = clamp(data[i] + gaussianRandom(rng) * sigma);
      data[i + 1] = clamp(data[i + 1] + gaussianRandom(rng) * sigma);
      data[i + 2] = clamp(data[i + 2] + gaussianRandom(rng) * sigma);
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  function applyLighting(canvas, options = {}) {
    const warmth = options.warmth || 1.05;
    const shadow = options.shadow || 0.24;
    const vignette = options.vignette || 0.18;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const width = canvas.width;
    const height = canvas.height;
    const image = ctx.getImageData(0, 0, width, height);
    const data = image.data;
    for (let y = 0; y < height; y += 1) {
      const fy = y / (height - 1);
      for (let x = 0; x < width; x += 1) {
        const fx = x / (width - 1);
        const grad = 1.05 - shadow * (0.55 * fx + 0.45 * fy);
        const dx = (fx - 0.5) * 2;
        const dy = (fy - 0.5) * 2;
        const vig = 1 - vignette * Math.min(1, (dx * dx + dy * dy) / 2);
        const factor = grad * vig;
        const i = (y * width + x) * 4;
        data[i] = clamp(data[i] * warmth * factor);
        data[i + 1] = clamp(data[i + 1] * factor);
        data[i + 2] = clamp(data[i + 2] * (2 - warmth) * factor);
      }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  const DISTORTIONS = [
    {
      id: 'clean',
      label: 'чистое изображение',
      apply: async (canvas) => cloneCanvas(canvas),
    },
    {
      id: 'rotate',
      label: 'поворот ~±4° на фоне стола',
      apply: async (canvas, rng) => rotateOnTable(canvas, (rng() < 0.5 ? -1 : 1) * (3 + rng() * 1.4), rng),
    },
    {
      id: 'blur',
      label: 'лёгкое размытие',
      apply: async (canvas) => gaussianBlur(canvas, 1.1),
    },
    {
      id: 'jpeg',
      label: 'сильный JPEG (q=0.35)',
      apply: async (canvas) => jpegRoundtrip(canvas, 0.35),
    },
    {
      id: 'lowres',
      label: 'низкое разрешение 0.62 + JPEG 0.6',
      apply: async (canvas) => jpegRoundtrip(downscaleUp(canvas, 0.62), 0.6),
    },
    {
      id: 'shadow',
      label: 'неравномерный свет и тёплый оттенок',
      apply: async (canvas) => applyLighting(cloneCanvas(canvas), { warmth: 1.05, shadow: 0.24, vignette: 0.18 }),
    },
    {
      id: 'perspective',
      label: 'перспектива (трапеция) и поворот',
      apply: async (canvas, rng) => perspectiveOnTable(canvas, rng),
    },
    {
      id: 'combined',
      label: 'комбинированное «фото с телефона»',
      apply: async (canvas, rng) => {
        let out = perspectiveOnTable(canvas, rng);
        out = gaussianBlur(out, 0.8);
        addNoise(out, 9, rng);
        applyLighting(out, { warmth: 1.04, shadow: 0.26, vignette: 0.2 });
        return jpegRoundtrip(out, 0.55);
      },
    },
  ];
  const QUICK_IDS = new Set(['clean', 'rotate', 'blur', 'jpeg', 'combined']);

  function normalizeField(field, value) {
    const raw = String(value || '').toLowerCase().replace(/ё/g, 'е');
    if (field === 'phone') return raw.replace(/\D/g, '');
    if (field === 'email') return raw.replace(/\s+/g, '').replace(/[.,;:]+$/, '');
    return raw
      .replace(/[«»"'`]/g, '')
      .replace(/[-–—•·,.;:()/\\|]+/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const current = [i];
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      }
      previous = current;
    }
    return previous[b.length];
  }

  function similarity(a, b) {
    if (!a && !b) return 1;
    if (!a || !b) return 0;
    const distance = levenshtein(a, b);
    return 1 - distance / Math.max(a.length, b.length);
  }

  function compareParsed(expected, parsed) {
    const checks = FIELDS.map((field) => {
      const expectedNorm = normalizeField(field, expected[field]);
      const actualNorm = normalizeField(field, parsed[field]);
      let pass;
      let score;
      if (!expectedNorm) {
        pass = !actualNorm;
        score = pass ? 1 : 0;
      } else if (field === 'phone') {
        pass = expectedNorm === actualNorm;
        score = pass ? 1 : similarity(expectedNorm, actualNorm);
      } else {
        score = similarity(expectedNorm, actualNorm);
        pass = score >= TEXT_THRESHOLD;
      }
      return {
        field,
        expected: String(expected[field] || ''),
        actual: String(parsed[field] || ''),
        pass,
        score,
      };
    });
    return { checks, pass: checks.every((check) => check.pass) };
  }

  function runScan(canvas, filename) {
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    const app = win.VizitkaApp;
    const blobPromise = new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return blobPromise.then(async (blob) => {
      const file = new File([blob], filename, { type: 'image/png' });
      const input = doc.getElementById('galleryInput');
      const previousSource = app.state.uploadedSource;
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await waitFor(() => app.state.uploadedSource && app.state.uploadedSource !== previousSource, 10000, 'загрузка изображения');
      await waitFor(() => !app.state.busy, 5000, 'ожидание перед сканированием');
      doc.getElementById('scanButton').click();
      await waitFor(() => app.state.busy === true, 3000, 'старт сканирования');
      await waitFor(() => app.state.busy === false, 90000, 'окончание OCR');
      await delay(60);
      const contactVisible = !doc.getElementById('contactResultBody').hidden;
      const value = (id) => doc.getElementById(id).value || '';
      return {
        parsed: contactVisible ? {
          name: value('scanName'),
          position: value('scanPosition'),
          company: value('scanCompany'),
          phone: value('scanPhone'),
          email: value('scanEmail'),
        } : { name: '', position: '', company: '', phone: '', email: '' },
        raw: contactVisible ? doc.getElementById('rawOcrText').textContent : '',
        status: doc.getElementById('scanStatus').textContent || '',
      };
    });
  }

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildCases(mode) {
    const cases = [];
    CARDS.forEach((card) => {
      DISTORTIONS.forEach((distortion) => {
        if (mode === 'quick' && !QUICK_IDS.has(distortion.id)) return;
        cases.push({
          id: `${card.id}__${distortion.id}`,
          card,
          distortion,
          seed: hashString(`${card.id}::${distortion.id}`),
        });
      });
    });
    return cases;
  }

  function renderRow(result) {
    const row = document.createElement('tr');
    row.className = result.pass ? 'pass' : 'fail';
    const statusHtml = result.error
      ? '<span class="badge fail">ОШИБКА</span>'
      : result.pass
        ? '<span class="badge ok">OK</span>'
        : '<span class="badge fail">FAIL</span>';
    let fieldsHtml = '<span class="badge ok">все поля совпали</span>';
    if (result.error) {
      fieldsHtml = `<span class="badge fail">${escapeHtml(result.error)}</span>`;
    } else if (!result.pass) {
      const failed = result.checks.filter((check) => !check.pass);
      fieldsHtml = failed.map((check) => {
        const expected = check.expected || '—';
        const actual = check.actual || '—';
        return `<div class="diff"><b>${FIELD_LABELS[check.field]}</b>: «${escapeHtml(expected)}» → «${escapeHtml(actual)}» <span>(${Math.round(check.score * 100)}%)</span></div>`;
      }).join('');
    }
    const rawHtml = result.raw
      ? `<details><summary>текст OCR</summary><div class="raw">${escapeHtml(result.raw)}</div></details>`
      : '';
    row.innerHTML = `
      <td>${statusHtml}</td>
      <td><div>${escapeHtml(result.card.title)}</div><span class="badge">${escapeHtml(result.distortion.label)}</span></td>
      <td>${fieldsHtml}</td>
      <td>${rawHtml}</td>
    `;
    resultsBody.appendChild(row);
    return row;
  }

  function updateSummary(report) {
    const casesTotal = report.results.length;
    const casesPassed = report.results.filter((item) => item.pass).length;
    const fieldTotal = casesTotal * FIELDS.length;
    const fieldPassed = report.results.reduce((sum, item) => {
      if (item.error) return sum;
      return sum + item.checks.filter((check) => check.pass).length;
    }, 0);
    summary.hidden = false;
    summary.innerHTML = `
      <div class="stat"><strong>${casesPassed}/${casesTotal}</strong><span>кейсов полностью прошли</span></div>
      <div class="stat"><strong>${fieldPassed}/${fieldTotal}</strong><span>полей распознано верно (${Math.round((fieldPassed / fieldTotal) * 100)}%)</span></div>
      <div class="stat"><strong>${Math.round((casesPassed / casesTotal) * 100)}%</strong><span>точность кейсов</span></div>
    `;
    const perDistortion = {};
    DISTORTIONS.forEach((distortion) => {
      perDistortion[distortion.id] = { total: 0, passed: 0, fieldsTotal: 0, fieldsPassed: 0 };
    });
    report.results.forEach((item) => {
      const bucket = perDistortion[item.distortion.id];
      if (!bucket) return;
      bucket.total += 1;
      bucket.fieldsTotal += FIELDS.length;
      if (item.pass) bucket.passed += 1;
      if (!item.error) bucket.fieldsPassed += item.checks.filter((check) => check.pass).length;
    });
    const parts = DISTORTIONS
      .filter((distortion) => perDistortion[distortion.id].total > 0)
      .map((distortion) => {
        const bucket = perDistortion[distortion.id];
        return `${distortion.id}: ${bucket.passed}/${bucket.total} кейсов, ${bucket.fieldsPassed}/${bucket.fieldsTotal} полей`;
      });
    statusText.textContent = `Готово. ${parts.join(' · ')}`;
  }

  async function runAll() {
    if (window.__testRunning) return;
    window.__testRunning = true;
    runBtn.disabled = true;
    modeSelect.disabled = true;
    summary.hidden = true;
    resultsPanel.hidden = false;
    resultsBody.innerHTML = '';
    progressBar.style.width = '0%';
    statusText.textContent = 'Ожидаем загрузку приложения…';
    const mode = modeSelect.value;
    const cases = buildCases(mode);
    const results = [];
    const startedAt = performance.now();
    try {
      await waitFor(() => {
        const win = frame.contentWindow;
        const doc = frame.contentDocument;
        return win && win.VizitkaApp && doc && doc.getElementById('scanButton') && doc.getElementById('galleryInput');
      }, 20000, 'загрузка приложения');
      await waitFor(() => !frame.contentWindow.VizitkaApp.state.busy, 5000, 'приложение свободно');
      const rows = cases.map(() => null);
      for (let index = 0; index < cases.length; index += 1) {
        const testCase = cases[index];
        statusText.textContent = `Выполняется ${index + 1}/${cases.length}: ${testCase.card.title} — ${testCase.distortion.label}`;
        let result;
        try {
          const rng = mulberry32(testCase.seed);
          const base = makeCanvas(CARD_W, CARD_H);
          testCase.card.draw(base.getContext('2d'));
          const distorted = await testCase.distortion.apply(base, rng);
          const scan = await runScan(distorted, `${testCase.id}.png`);
          const comparison = compareParsed(testCase.card.expected, scan.parsed);
          result = {
            id: testCase.id,
            card: testCase.card,
            distortion: testCase.distortion,
            parsed: scan.parsed,
            raw: scan.raw,
            status: scan.status,
            checks: comparison.checks,
            pass: comparison.pass,
          };
        } catch (error) {
          console.error('Ошибка теста', testCase.id, error);
          result = {
            id: testCase.id,
            card: testCase.card,
            distortion: testCase.distortion,
            parsed: { name: '', position: '', company: '', phone: '', email: '' },
            raw: '',
            status: '',
            checks: [],
            pass: false,
            error: error && error.message ? error.message : String(error),
          };
        }
        results.push(result);
        rows[index] = renderRow(result);
        rows[index].scrollIntoView({ block: 'nearest' });
        const percent = Math.round(((index + 1) / cases.length) * 100);
        progressBar.style.width = `${percent}%`;
      }
      const report = {
        mode,
        startedAt: new Date(startedAt).toISOString(),
        durationMs: Math.round(performance.now() - startedAt),
        results,
      };
      updateSummary(report);
      window.__lastTestReport = report;
    } catch (error) {
      console.error(error);
      statusText.textContent = 'Тесты остановлены: ' + (error && error.message ? error.message : String(error));
      window.__lastTestReport = { mode, error: String(error), results };
    } finally {
      window.__testRunning = false;
      runBtn.disabled = false;
      modeSelect.disabled = false;
    }
  }

  runBtn.addEventListener('click', runAll);
})();
