(() => {
  'use strict';

  const SAMPLE = {
    name: 'Анна Соколова',
    position: 'Продуктовый дизайнер',
    phone: '+7 999 123-45-67',
    company: 'Card Studio',
    email: 'anna@card.studio',
    site: 'https://example.com',
  };
  const STORAGE_KEY = 'vizitka-draft-v1';
  const $ = (id) => document.getElementById(id);
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const fields = {
    name: $('name'),
    position: $('position'),
    phone: $('phone'),
    company: $('company'),
    email: $('email'),
    site: $('site'),
  };
  const fieldErrorIds = { name: 'err-name', position: 'err-position', phone: 'err-phone', email: 'err-email', site: 'err-site' };
  const touched = new Set();
  let saveTimer = null;
  let toastTimer = null;

  const state = {
    view: 'card',
    draftLoaded: false,
    currentQrUrl: '',
    stream: null,
    cameraOn: false,
    cameraStarting: false,
    uploadedSource: null,
    uploadedUrl: null,
    ocrWorker: null,
    busy: false,
    redirectTimer: null,
    editorOpen: false,
    editorSnapshot: null,
  };

  // ---------- Utilities ----------
  function toast(message) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove('is-visible'), 2400);
  }

  function show(el, visible) {
    if (el) el.hidden = !visible;
  }

  function digitsOnly(value) {
    return String(value || '').replace(/\D/g, '');
  }

  function normalizeUrl(raw) {
    let value = String(raw || '').trim();
    if (!value) return '';
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) value = 'https://' + value;
    try {
      const url = new URL(value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      return url.href;
    } catch (error) {
      return '';
    }
  }

  function isHttpUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch (error) {
      return false;
    }
  }

  function phoneToE164(value) {
    let digits = digitsOnly(value);
    if (!digits) return '';
    if (digits.length === 11 && digits.startsWith('8')) digits = '7' + digits.slice(1);
    if (digits.length === 10) digits = '7' + digits;
    return '+' + digits;
  }

  function formatPhoneDisplay(value) {
    const raw = String(value || '').trim();
    let digits = digitsOnly(raw);
    if (digits.length === 11 && digits.startsWith('8')) digits = '7' + digits.slice(1);
    if (digits.length === 11 && digits.startsWith('7')) {
      return `+7 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9, 11)}`;
    }
    if (digits.length === 10) {
      return `+7 (${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 8)}-${digits.slice(8, 10)}`;
    }
    return raw;
  }

  function formatPhoneInput() {
    const raw = fields.phone.value.trim();
    if (!raw) return;
    const formatted = formatPhoneDisplay(raw);
    if (formatted && formatted !== raw) fields.phone.value = formatted;
  }

  function slugify(value, fallback) {
    const cleaned = String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return cleaned || fallback || 'file';
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function copyText(text, message) {
    if (!text) {
      toast('Нечего копировать');
      return false;
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand('copy');
        area.remove();
        if (!ok) throw new Error('copy failed');
      }
      if (message) toast(message);
      return true;
    } catch (error) {
      toast('Не удалось скопировать. Выделите текст вручную.');
      return false;
    }
  }

  // ---------- Card form and preview ----------
  function rawDraft() {
    return {
      name: fields.name.value,
      position: fields.position.value,
      phone: fields.phone.value,
      company: fields.company.value,
      email: fields.email.value,
      site: fields.site.value,
    };
  }

  function collectCard() {
    return {
      name: fields.name.value.trim(),
      position: fields.position.value.trim(),
      phone: fields.phone.value.trim(),
      company: fields.company.value.trim(),
      email: fields.email.value.trim(),
      site: normalizeUrl(fields.site.value),
    };
  }

  function validateCard(data) {
    const errors = {};
    if (!data.name) errors.name = 'Введите имя и фамилию';
    else if (data.name.length < 2) errors.name = 'Слишком короткое имя';

    if (!data.position) errors.position = 'Введите должность';

    if (!data.phone) errors.phone = 'Введите телефон';
    else {
      const digitCount = digitsOnly(data.phone).length;
      if (digitCount < 10 || digitCount > 15) errors.phone = 'Проверьте номер: нужно 10–15 цифр';
    }

    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(data.email)) {
      errors.email = 'Проверьте адрес почты';
    }

    if (fields.site.value.trim() && !data.site) errors.site = 'Ссылка должна начинаться с http:// или https://';
    else if (data.site && data.site.length > 700) errors.site = 'Слишком длинная ссылка для QR-кода';

    return errors;
  }

  function showFieldErrors(errors, showAll) {
    Object.keys(fields).forEach((key) => {
      const errorEl = $(fieldErrorIds[key]);
      const input = fields[key];
      const message = errors[key] || '';
      const hasValue = input.value.trim().length > 0;
      const shouldShow = Boolean(message) && (showAll || touched.has(key) || (hasValue && key !== 'site') || (key === 'email' && hasValue));
      if (errorEl) errorEl.textContent = shouldShow ? message : '';
      if (shouldShow) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    });
  }

  function initialsFromName(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'V';
    return words.slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  }

  function siteLabel(url) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.replace(/^www\./, '');
      const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
      return host + path;
    } catch (error) {
      return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
    }
  }

  function renderCardPreview(data) {
    const name = data.name || 'Ваше имя';
    $('bcName').textContent = name;
    $('bcPosition').textContent = data.position || 'Должность';
    $('bcMonogram').textContent = initialsFromName(data.name);

    const company = $('bcCompany');
    company.textContent = data.company;
    company.hidden = !data.company;

    const phone = $('bcPhone');
    const phoneDisplay = data.phone ? formatPhoneDisplay(data.phone) : 'Телефон';
    phone.textContent = phoneDisplay;
    if (data.phone) phone.href = 'tel:' + phoneToE164(data.phone);
    else phone.removeAttribute('href');

    const email = $('bcEmail');
    email.textContent = data.email || 'Email';
    if (data.email) email.href = 'mailto:' + data.email;
    else email.removeAttribute('href');
    email.hidden = !data.email;

    const site = $('bcSite');
    if (data.site) {
      site.textContent = siteLabel(data.site);
      site.href = data.site;
      site.hidden = false;
    } else {
      site.hidden = true;
      site.removeAttribute('href');
    }
  }

  function drawRoundedRect(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function drawQrWatermark(ctx, size) {
    const center = size / 2;
    const badge = Math.round(size * 0.17);
    const backing = Math.round(badge * 1.18);

    ctx.save();
    ctx.shadowColor = 'rgba(16, 32, 26, 0.22)';
    ctx.shadowBlur = size * 0.016;
    ctx.shadowOffsetY = size * 0.006;
    ctx.fillStyle = '#ffffff';
    drawRoundedRect(ctx, center - backing / 2, center - backing / 2, backing, backing, backing * 0.22);
    ctx.fill();
    ctx.restore();

    const inner = badge;
    const x = center - inner / 2;
    const y = center - inner / 2;
    const grad = ctx.createLinearGradient(x, y, x + inner, y + inner);
    grad.addColorStop(0, '#14725d');
    grad.addColorStop(0.72, '#0e5b4b');
    grad.addColorStop(1, '#0c4f41');
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, x, y, inner, inner, inner * 0.22);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(inner * 0.62)}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('V', center, center + inner * 0.035);

    ctx.beginPath();
    ctx.arc(center + inner * 0.27, center - inner * 0.27, inner * 0.085, 0, Math.PI * 2);
    ctx.fillStyle = '#f0a068';
    ctx.fill();
  }

  function drawQr(url) {
    const canvas = $('qrCanvas');
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const qr = qrcode(0, 'H');
    qr.addData(url, 'Byte');
    qr.make();
    const count = qr.getModuleCount();
    const quiet = 4;
    const total = count + quiet * 2;
    const cell = Math.floor(size / total);
    const offset = Math.floor((size - cell * total) / 2);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#10201a';
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) {
          ctx.fillRect(offset + (col + quiet) * cell, offset + (row + quiet) * cell, cell, cell);
        }
      }
    }
    drawQrWatermark(ctx, size);
  }

  function setQrButtonsEnabled(enabled) {
    const download = $('downloadQr');
    const open = $('openSite');
    const copy = $('copyUrl');
    download.disabled = !enabled;
    copy.disabled = !enabled;
    open.classList.toggle('is-disabled', !enabled);
    open.setAttribute('aria-disabled', String(!enabled));
    open.tabIndex = enabled ? 0 : -1;
    $('qrUrlText').classList.toggle('is-disabled', !enabled);
  }

  function updatePreview(options = {}) {
    const showAll = Boolean(options.showAllErrors);
    const data = collectCard();
    const errors = validateCard(data);
    const hasErrors = Object.keys(errors).length > 0;
    showFieldErrors(errors, showAll);

    renderCardPreview(data);

    const canvas = $('qrCanvas');
    const empty = $('qrEmpty');
    const urlText = $('qrUrlText');
    const openSite = $('openSite');

    if (hasErrors || !data.site) {
      state.currentQrUrl = '';
      canvas.hidden = true;
      empty.hidden = false;
      const emptyTitle = $('qrEmptyTitle');
      if (emptyTitle) {
        if (errors.site) emptyTitle.textContent = 'Проверьте адрес личного сайта';
        else if (!data.site) emptyTitle.textContent = 'Укажите личный сайт, чтобы получить QR-код';
        else emptyTitle.textContent = 'Здесь появится QR-код';
      }
      urlText.textContent = '';
      urlText.removeAttribute('href');
      urlText.removeAttribute('title');
      openSite.removeAttribute('href');
      setQrButtonsEnabled(false);
      return;
    }

    state.currentQrUrl = data.site;
    drawQr(data.site);
    canvas.hidden = false;
    empty.hidden = true;
    canvas.setAttribute('aria-label', `QR-код со ссылкой на сайт ${siteLabel(data.site)} с водяным знаком в центре`);

    urlText.textContent = data.site;
    urlText.href = data.site;
    urlText.title = data.site;
    openSite.href = data.site;
    setQrButtonsEnabled(true);
  }

  function saveDraftNow() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rawDraft()));
    } catch (error) {
      /* localStorage может быть недоступен в приватном режиме */
    }
  }

  function saveDraftSoon() {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveDraftNow, 180);
  }

  function openEditor() {
    const editor = $('cardForm');
    const editButton = $('editCardBtn');
    if (!state.editorOpen) {
      state.editorSnapshot = JSON.stringify(rawDraft());
      state.editorOpen = true;
      editor.hidden = false;
      editButton.setAttribute('aria-expanded', 'true');
    }
    editor.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    window.setTimeout(() => fields.name.focus({ preventScroll: true }), reduceMotion ? 0 : 260);
  }

  function closeEditor() {
    state.editorOpen = false;
    $('cardForm').hidden = true;
    $('editCardBtn').setAttribute('aria-expanded', 'false');
  }

  function cancelEdit() {
    if (!state.editorOpen) return;
    if (state.editorSnapshot) {
      try {
        const snapshot = JSON.parse(state.editorSnapshot);
        setFormValues(snapshot);
      } catch (error) {
        /* если снимок повреждён, оставляем поля как есть */
      }
      touched.clear();
      state.editorSnapshot = null;
      saveDraftNow();
      updatePreview();
    }
    closeEditor();
    $('cardPanel').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    toast('Изменения отменены');
  }

  function setFormValues(values) {
    fields.name.value = values.name || '';
    fields.position.value = values.position || '';
    fields.phone.value = values.phone || '';
    fields.company.value = values.company || '';
    fields.email.value = values.email || '';
    fields.site.value = values.site || '';
  }

  function fillSample() {
    setFormValues(SAMPLE);
    touched.clear();
    saveDraftSoon();
    updatePreview();
    toast('Подставлен пример — замените данные своими');
  }

  function clearCard() {
    setFormValues({});
    touched.clear();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      /* ignore */
    }
    updatePreview();
    fields.name.focus();
    toast('Поля очищены');
  }

  function cardAsText() {
    const data = collectCard();
    const lines = [];
    if (data.name) lines.push(data.name);
    if (data.position) lines.push(data.position);
    if (data.company) lines.push(data.company);
    if (data.phone) lines.push('Телефон: ' + formatPhoneDisplay(data.phone));
    if (data.email) lines.push('Email: ' + data.email);
    if (data.site) lines.push('Сайт: ' + data.site);
    return lines.join('\n');
  }

  function loadDraft() {
    let draft = null;
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') draft = parsed;
      }
    } catch (error) {
      draft = null;
    }
    if (draft && typeof draft === 'object') {
      setFormValues(draft);
      state.draftLoaded = true;
    } else {
      setFormValues(SAMPLE);
    }
    updatePreview();
  }

  // ---------- Scanner / camera ----------
  function setScanStatus(message, type) {
    const el = $('scanStatus');
    el.textContent = message;
    el.className = 'status' + (type ? ' ' + type : '');
    el.hidden = false;
  }

  function setProgressVisible(visible) {
    $('ocrProgressWrap').hidden = !visible;
  }

  function setProgress(percent, text) {
    const value = Math.max(0, Math.min(100, Math.round(percent)));
    $('ocrProgressBar').style.width = value + '%';
    $('ocrProgress').setAttribute('aria-valuenow', String(value));
    if (text) $('ocrProgressText').textContent = text;
    setProgressVisible(true);
  }

  function statusLabel(status) {
    const map = {
      'loading tesseract core': 'Загружаем OCR-ядро',
      'initializing tesseract': 'Инициализируем OCR',
      'loading language traineddata': 'Загружаем русский и английский словари',
      'initializing api': 'Готовим распознавание',
      'recognizing text': 'Распознаём текст визитки',
    };
    return map[status] || 'Обрабатываем изображение';
  }

  function setBusy(busy) {
    state.busy = busy;
    const button = $('scanButton');
    button.disabled = busy;
    button.innerHTML = busy ? 'Сканируем…' : 'Сканировать <span aria-hidden="true">→</span>';
    document.body.classList.toggle('is-busy', busy);
  }

  function canUseCamera() {
    return Boolean(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  async function startCamera() {
    if (state.cameraStarting) return;
    if (!canUseCamera()) {
      const message = window.isSecureContext
        ? 'Браузер не поддерживает доступ к камере. Загрузите фото визитки или QR-кода.'
        : 'Камера работает только на HTTPS или localhost. Откройте сайт по HTTPS (например, на GitHub Pages) или загрузите фото.';
      setScanStatus(message, 'error');
      return;
    }

    clearUploadedImage();
    state.cameraStarting = true;
    $('toggleCamera').disabled = true;
    $('toggleCamera').textContent = 'Включаем камеру…';
    setScanStatus('Запрашиваем доступ к камере…', 'info');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      });
      if (state.view !== 'scanner' || state.uploadedSource) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      state.stream = stream;
      state.cameraOn = true;
      const video = $('cameraVideo');
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      $('cameraPlaceholder').hidden = true;
      $('scannerViewport').classList.add('has-media');
      $('toggleCamera').textContent = 'Выключить камеру';
      setScanStatus('Камера включена. Наведите её на QR-код или визитку и нажмите «Сканировать».', 'info');
    } catch (error) {
      stopCamera();
      let message = 'Не удалось включить камеру. Загрузите фото визитки или QR-кода.';
      if (error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) {
        message = 'Доступ к камере запрещён. Разрешите камеру в настройках браузера или загрузите фото.';
      } else if (error && error.name === 'NotFoundError') {
        message = 'Камера не найдена. Загрузите готовое фото визитки или QR-кода.';
      }
      setScanStatus(message, 'error');
    } finally {
      state.cameraStarting = false;
      $('toggleCamera').disabled = false;
      if (!state.cameraOn) $('toggleCamera').textContent = 'Включить камеру';
    }
  }

  function stopCamera() {
    if (state.stream) {
      state.stream.getTracks().forEach((track) => track.stop());
      state.stream = null;
    }
    state.cameraOn = false;
    const video = $('cameraVideo');
    video.pause();
    video.srcObject = null;
    video.hidden = true;
    $('toggleCamera').textContent = 'Включить камеру';
    if (!state.uploadedSource) {
      $('cameraPlaceholder').hidden = false;
      $('scannerViewport').classList.remove('has-media');
    }
  }

  function clearUploadedImage() {
    if (state.uploadedUrl) {
      URL.revokeObjectURL(state.uploadedUrl);
      state.uploadedUrl = null;
    }
    state.uploadedSource = null;
    const img = $('uploadPreview');
    img.hidden = true;
    img.removeAttribute('src');
    if (!state.cameraOn) {
      $('cameraPlaceholder').hidden = false;
      $('scannerViewport').classList.remove('has-media');
    }
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ image: img, url });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Не удалось открыть изображение'));
      };
      img.src = url;
    });
  }

  async function handleFileInput(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      setScanStatus('Выберите файл изображения: JPEG, PNG или WebP.', 'error');
      input.value = '';
      return;
    }
    stopCamera();
    clearResult();
    try {
      const loaded = await loadImageFromFile(file);
      clearUploadedImage();
      state.uploadedSource = loaded.image;
      state.uploadedUrl = loaded.url;
      const preview = $('uploadPreview');
      preview.src = loaded.url;
      preview.hidden = false;
      $('cameraPlaceholder').hidden = true;
      $('scannerViewport').classList.add('has-media');
      $('scanStatus').hidden = true;
      setProgressVisible(false);
      setScanStatus('Фото загружено. Нажмите «Сканировать».', 'info');
    } catch (error) {
      setScanStatus(error.message || 'Не удалось открыть изображение.', 'error');
    }
    input.value = '';
  }

  // ---------- Image analysis ----------
  function makeCanvasFromSource(source, maxSide) {
    let width = 0;
    let height = 0;
    if (source instanceof HTMLVideoElement) {
      width = source.videoWidth;
      height = source.videoHeight;
    } else if (source instanceof HTMLImageElement) {
      width = source.naturalWidth;
      height = source.naturalHeight;
    } else if (source instanceof HTMLCanvasElement) {
      width = source.width;
      height = source.height;
    }
    if (!width || !height) throw new Error('Пустой кадр');
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function decodeQrCanvas(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (typeof jsQR !== 'function') return '';
    const result = jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' });
    return result && result.data ? String(result.data).trim() : '';
  }

  function findQrInSource(source) {
    const full = makeCanvasFromSource(source, 1400);
    let text = decodeQrCanvas(full);
    if (text) return text;

    if (full.width >= 500 && full.height >= 500) {
      const cropW = Math.round(full.width * 0.72);
      const cropH = Math.round(full.height * 0.72);
      const crop = document.createElement('canvas');
      crop.width = cropW;
      crop.height = cropH;
      const cctx = crop.getContext('2d', { willReadFrequently: true });
      cctx.drawImage(full, Math.round((full.width - cropW) / 2), Math.round((full.height - cropH) / 2), cropW, cropH, 0, 0, cropW, cropH);
      text = decodeQrCanvas(crop);
    }
    return text;
  }

  function makeOcrCanvas(source) {
    const sourceWidth = source.videoWidth || source.naturalWidth || source.width || 1;
    const sourceHeight = source.videoHeight || source.naturalHeight || source.height || 1;
    const maxSide = Math.max(sourceWidth, sourceHeight);
    let scale = 1;
    if (maxSide > 1800) scale = 1800 / maxSide;
    else if (maxSide < 1600) scale = Math.min(2.5, 1600 / maxSide);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = image.data;
    const histogram = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4) {
      const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      data[i] = gray;
      data[i + 1] = gray;
      data[i + 2] = gray;
      histogram[gray] += 1;
    }
    let half = (data.length / 4) / 2;
    let median = 0;
    for (let g = 0; g < 256; g += 1) {
      half -= histogram[g];
      if (half <= 0) {
        median = g;
        break;
      }
    }
    const invert = median < 100;
    for (let i = 0; i < data.length; i += 4) {
      let value = Math.max(0, Math.min(255, Math.round((data[i] - 128) * 1.12 + 128 + 4)));
      if (invert) value = 255 - value;
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  async function ensureOcrWorker() {
    if (state.ocrWorker) return state.ocrWorker;
    if (typeof Tesseract === 'undefined' || typeof Tesseract.createWorker !== 'function') {
      throw new Error('OCR-библиотека не загрузилась');
    }
    setProgress(0, 'Загружаем OCR-движок…');
    const worker = await Tesseract.createWorker('rus+eng', 1, {
      workerPath: './vendor/tesseract-worker.min.js',
      corePath: './vendor/tesseract-core-simd-lstm.wasm.js',
      langPath: './vendor/tessdata',
      logger: (message) => {
        if (message && typeof message.progress === 'number') {
          const percent = Math.round(message.progress * 100);
          setProgress(percent, `${statusLabel(message.status)}… ${percent}%`);
        }
      },
    });
    try {
      await worker.setParameters({ tessedit_pageseg_mode: '3', preserve_interword_spaces: '1' });
    } catch (error) {
      console.warn('Tesseract setParameters:', error);
    }
    state.ocrWorker = worker;
    return worker;
  }

  async function recognizeText(source) {
    const worker = await ensureOcrWorker();
    const ocrCanvas = makeOcrCanvas(source);
    setProgress(0, 'Распознаём текст визитки…');
    const result = await worker.recognize(ocrCanvas);
    const data = result && result.data ? result.data : result;
    return {
      text: data && typeof data.text === 'string' ? data.text.trim() : '',
      confidence: data && typeof data.confidence === 'number' ? data.confidence : 0,
    };
  }

  // ---------- Business card parsing ----------
  const POSITION_RE = /(директор|менеджер|разработчик|программист|дизайнер|основатель|основательница|руководитель|специалист|инженер|аналитик|маркетолог|бухгалтер|юрист|консультант|координатор|ассистент|владелец|партн[её]р|президент|вице|главный|старший|младший|продуктовый|арт-?директор|креативный|технический|коммерческий|генеральный|редактор|продюсер|архитектор|преподаватель|доцент|профессор|заведующ\w*|декан|ректор|врач|медсестр\w*|тестировщик|верстальщик|копирайтер|фотограф|видеограф|оператор|мастер|техник|механик|водитель|повар|администратор|секретарь|продавец|кассир|экономист|финансист|аудитор|логист|тренер|советник|эксперт|стаж[её]р|практикант|фрилансер|предприниматель|учредитель|заместитель|начальник|методист|воспитатель|психолог|педагог|учитель|научный\s+сотрудник|ceo|cto|cfo|coo|cmo|founder|co-?founder|manager|director|designer|developer|engineer|specialist|analyst|consultant|assistant|owner|partner|lead|head|chief|marketing|sales|editor|architect|teacher|professor|lecturer|researcher|scientist|student|intern|freelancer|entrepreneur)/i;
  const COMPANY_RE = /(ооо|оао|зао|пао|(?<![\p{L}\p{N}])(?:OOO|O0O|000|AHO|AНO|3AO|3A0|OAO|OАO|ПAO)(?![\p{L}\p{N}])|(?<![\p{L}])ип(?![\p{L}])|(?<![\p{L}])ано(?![\p{L}])|(?<![\p{L}])нко(?![\p{L}])|компания|организация|фирма|группа|холдинг|студия|агентство|банк|университет|институт|академия|школа|лицей|гимназия|колледж|лаборатория|сервис|центр|фонд|ассоциация|союз|studio|group|company|agency|bank|university|institute|school|college|academy|lab|labs|digital|tech|soft|systems?|solutions?|media|bureau|office|store|shop|market|clinic|hospital|fund|foundation|association|union|\binc\b|\bltd\b|\bllc\b|\bcorp\b|gmbh)/iu;
  const ADDRESS_RE = /(?<![\p{L}])(?:ул\.?\s|улица(?![\p{L}])|пр-?т(?![\p{L}])|проспект(?![\p{L}])|пер\.?\s|переулок(?![\p{L}])|наб\.?\s|набережная(?![\p{L}])|шоссе(?![\p{L}])|бульвар(?![\p{L}])|б-р(?![\p{L}])|пл\.?\s|площадь(?![\p{L}])|д\.\s*\d|дом\s+\d|корп\.?\s*\d|стр\.?\s*\d|оф\.?\s*\d|офис\s+\d|кв\.?\s*\d|этаж(?![\p{L}])|г\.\s*[А-ЯЁA-Z]|город\s+[А-ЯЁA-Z]|россия(?![\p{L}])|индекс(?![\p{L}])|\d{6}(?!\d))/iu;
  const LABEL_NAME_RE = /^(?:фио|имя(?:\s+и\s+фамилия)?|name)\s*[:\-–—]\s*(.+)$/i;
  const LABEL_POSITION_RE = /^(?:должность|позиция|position|job\s*title)\s*[:\-–—]\s*(.+)$/i;
  const LABEL_COMPANY_RE = /^(?:компания|организация|место\s+работы|company|organization|employer)\s*[:\-–—]\s*(.+)$/i;
  const CYR_LOOKALIKES = {
    а: 'a', А: 'A', е: 'e', Е: 'E', о: 'o', О: 'O', р: 'p', Р: 'P',
    с: 'c', С: 'C', у: 'y', У: 'Y', х: 'x', Х: 'X', і: 'i', І: 'I',
    ѕ: 's', Ѕ: 'S', ј: 'j', Ј: 'J',
  };
  const FILE_EXT_RE = /\.(?:jpe?g|png|gif|bmp|webp|svg|pdf|docx?|xlsx?|pptx?|txt|zip|rar|exe|mp[34]|avi|mov)$/i;

  const SCRIPT_TO_LATIN = {
    А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X', І: 'I', Ѕ: 'S', Ј: 'J',
    а: 'a', е: 'e', к: 'k', о: 'o', п: 'n', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ѕ: 's', ј: 'j',
  };
  const SCRIPT_TO_CYRILLIC = {
    A: 'А', B: 'В', E: 'Е', K: 'К', M: 'М', H: 'Н', O: 'О', P: 'Р', C: 'С', T: 'Т', Y: 'У', X: 'Х',
    a: 'а', e: 'е', k: 'к', o: 'о', p: 'р', c: 'с', y: 'у', x: 'х',
  };

  function fixLatinLookalikes(value) {
    return String(value || '').replace(/[аАеЕоОрРсСуУхХіІѕЅјЈ]/g, (ch) => CYR_LOOKALIKES[ch] || ch);
  }

  function normalizeMixedScript(value) {
    const text = String(value || '');
    const letters = text.match(/\p{L}/gu) || [];
    if (!letters.length) return text;
    let cyrillic = 0;
    let latin = 0;
    letters.forEach((ch) => {
      if (/[А-ЯЁа-яё]/.test(ch)) cyrillic += 1;
      else if (/[A-Za-z]/.test(ch)) latin += 1;
    });
    if (!cyrillic || !latin || cyrillic === latin) return text;
    const toLatin = latin > cyrillic;
    const map = toLatin ? SCRIPT_TO_LATIN : SCRIPT_TO_CYRILLIC;
    const sourceRe = toLatin ? /[А-ЯЁа-яё]/g : /[A-Za-z]/g;
    return text.replace(/\S+/g, (token) => {
      const sourceLetters = token.match(sourceRe);
      if (!sourceLetters) return token;
      if (sourceLetters.some((ch) => !map[ch])) return token;
      return token.replace(sourceRe, (ch) => map[ch]);
    });
  }

  function cleanOcrLines(rawText) {
    return String(rawText || '')
      .replace(/\r/g, '')
      .split('\n')
      .flatMap((line) => line.split(/\t+|\s{4,}|\s*[|•·]\s*/))
      .map((line) => line
        .replace(/[ \t]+/g, ' ')
        .replace(/^[|•·*_=~\-–—]+/g, '')
        .replace(/[|•·*_=~\-–—]+$/g, '')
        .replace(/^[a-z]{1,4}['’`~|._-][a-z'’`~|._-]*\s+(?=[А-ЯЁA-Z][а-яёa-z])/u, '')
        .trim())
      .filter((line) => line && /[\p{L}\p{N}]/u.test(line) && !/^[a-z]{1,4}['’`~|._-][a-z'’`~|._-]*$/i.test(line));
  }

  function extractEmail(text) {
    const raw = fixLatinLookalikes(String(text || ''));
    const matches = raw.match(/[A-Za-z0-9_%+-]+(?:\s*\.\s*[A-Za-z0-9_%+-]+)*\s*@\s*[A-Za-z0-9-]+(?:\s*[.,]\s*[A-Za-z0-9-]+)+/g) || [];
    for (const candidate of matches) {
      const compact = candidate.replace(/\s+/g, '').replace(/[.,;:]+$/g, '');
      const atIndex = compact.indexOf('@');
      if (atIndex <= 0) continue;
      const local = compact.slice(0, atIndex);
      let domain = compact.slice(atIndex + 1).replace(/,/g, '.');
      if (!domain) continue;
      domain = domain.replace(/\.ry$/i, '.ru').replace(/\.c0m$/i, '.com');
      const tld = domain.split('.').pop() || '';
      if (!/^[A-Za-z]{2,24}$/.test(tld)) continue;
      if (!/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(domain)) continue;
      const result = `${local}@${domain}`;
      if (result.length > 254) continue;
      return result.toLowerCase();
    }
    return '';
  }

  function extractSite(text) {
    const raw = fixLatinLookalikes(String(text || ''));
    const withoutEmails = raw.replace(/[A-Za-z0-9._%+-]+\s*@\s*[A-Za-z0-9-]+(?:\s*\.\s*[A-Za-z0-9-]+)+/g, ' ');

    const tryCandidate = (value) => {
      let candidate = String(value || '').trim()
        .replace(/^[«»"'(\[]+/, '')
        .replace(/[.,;:!?)\]»"']+$/g, '');
      if (!candidate) return '';
      candidate = candidate
        .replace(/^(?:сайт|site|web|веб|портфолио)\s*[:\-–—]\s*/i, '')
        .replace(/^[:\-–—\s]+/, '');
      if (!candidate || FILE_EXT_RE.test(candidate.split(/[\/?#]/)[0])) return '';
      if (!/[a-zа-яё0-9]\.[a-zа-яё0-9]/i.test(candidate)) return '';
      const normalized = normalizeUrl(candidate);
      return normalized ? siteLabel(normalized) : '';
    };

    const explicitPatterns = [
      /(?:https?:\/\/|www\.)[^\s,;]+/gi,
      /(?:^|[\s(])(?:сайт|site|web|веб|портфолио)\s*[:\-–—]\s*([^\s,;)]+)/gi,
    ];
    for (const pattern of explicitPatterns) {
      let match;
      while ((match = pattern.exec(withoutEmails))) {
        const label = tryCandidate(match[1] !== undefined ? match[1] : match[0]);
        if (label) return label;
      }
    }

    const domainRe = /(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24})(?:\/[^\s,;)]*)?/gi;
    let domainMatch;
    while ((domainMatch = domainRe.exec(withoutEmails))) {
      const candidate = domainMatch[0];
      const before = domainMatch.index > 0 ? withoutEmails[domainMatch.index - 1] : '';
      const after = withoutEmails[domainMatch.index + candidate.length] || '';
      if (/[@\w.-]/.test(before) || /[@\w-]/.test(after)) continue;
      const label = tryCandidate(candidate);
      if (label) return label;
    }
    return '';
  }

  function extractPhone(text) {
    const candidates = String(text || '').match(/(?:\+?\d[\d\s().-]{7,}\d)/g) || [];
    let best = '';
    let bestScore = -1;
    candidates.forEach((candidate) => {
      const digits = digitsOnly(candidate);
      if (digits.length < 10 || digits.length > 15) return;
      let score = 0;
      if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) score += 4;
      else if (digits.length === 10) score += 3;
      else score += 1;
      if (/^[+]/.test(candidate.trim())) score += 1;
      if (/[()\-\s]/.test(candidate)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = candidate.trim();
      }
    });
    return best;
  }

  function isLikelyName(line) {
    if (!line || line.length > 60) return false;
    if (/\d/.test(line) || /[@/\\]/.test(line)) return false;
    if (POSITION_RE.test(line) || COMPANY_RE.test(line) || ADDRESS_RE.test(line)) return false;
    const words = line.split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 4) return false;
    const letters = line.replace(/[^\p{L}]/gu, '');
    if (letters.length < 4) return false;
    const capitalized = words.filter((word) => /^[A-ZА-ЯЁ]/.test(word)).length;
    if (capitalized < 2) return false;
    const stopWords = words.filter((word) => /^(ул|улица|г|город|тел|телефон|email|e-?mail|сайт|www|http|https|ооо|оао|зао|пао|ип|офис|дом|кв|корп|стр|отдел|департамент)$/i.test(word));
    return stopWords.length === 0;
  }

  function scoreNameCandidate(line, index) {
    if (!isLikelyName(line)) return -1;
    const words = line.split(/\s+/).filter(Boolean);
    let score = 4;
    if (words.length === 2 || words.length === 3) score += 2;
    else if (words.length === 4) score += 1;
    if (/^[А-ЯЁA-Z][а-яёa-z]+(?:-[А-ЯЁA-Z]?[а-яёa-z]+)?(?:\s+[А-ЯЁA-Z][а-яёa-z]+(?:-[А-ЯЁA-Z]?[а-яёa-z]+)?){1,3}$/.test(line)) score += 2;
    if (words.length >= 3 && /(?:ович|евич|ич|овна|евна|ична|инична)$/i.test(words[2])) score += 2;
    if (/^[А-ЯЁA-Z]\.\s?(?:[А-ЯЁA-Z]\.\s?)?[А-ЯЁA-Z][а-яёa-z-]+$/.test(line)) score += 2;
    if (index <= 2) score += 2;
    if (index === 0) score += 1;
    if (line === line.toUpperCase() && line !== line.toLowerCase()) score -= 3;
    return score;
  }

  function isPlausiblePositionFallback(line) {
    if (!line || line.length > 70) return false;
    if (/\d/.test(line) || /[@/\\]/.test(line)) return false;
    const words = line.split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 6) return false;
    if (COMPANY_RE.test(line)) return false;
    if (/^(?:ооо|оао|зао|пао|ано|нко|ип)(?![\p{L}])/iu.test(line) || /[«»"]/.test(line)) return false;
    if (line === line.toUpperCase()) return false;
    return /[А-ЯЁA-Za-zа-яё]/.test(line);
  }

  function isPlausibleCompanyFallback(line) {
    if (!line || line.length > 80) return false;
    if (/[@/\\]/.test(line)) return false;
    if (POSITION_RE.test(line) || ADDRESS_RE.test(line)) return false;
    const words = line.split(/\s+/).filter(Boolean);
    if (words.length > 8) return false;
    const letters = line.replace(/[^\p{L}]/gu, '');
    return letters.length >= 2;
  }

  function parseBusinessCard(rawText) {
    const text = String(rawText || '');
    const lines = cleanOcrLines(text);
    const email = extractEmail(text);
    const phone = extractPhone(text);
    const site = extractSite(text);

    const used = new Set();
    const contactLines = lines.map((line) => {
      const lower = line.toLowerCase();
      if (extractEmail(line) || extractPhone(line) || extractSite(line)) return true;
      if (/(?:тел\.?|телефон|моб\.?|mobile|phone|e-?mail|почта)\s*[:\-–—]/i.test(line)) return true;
      if (/(?:сайт|site|web|веб|портфолио)\s*[:\-–—]/i.test(line)) return true;
      if (email && lower.includes(email)) return true;
      if (site && lower.includes(site.toLowerCase())) return true;
      if (phone && digitsOnly(line).includes(digitsOnly(phone)) && digitsOnly(line).length <= 15) return true;
      return false;
    });
    lines.forEach((line, index) => {
      if (contactLines[index] || ADDRESS_RE.test(line)) used.add(index);
    });

    let name = '';
    let position = '';
    let company = '';
    let nameIndex = -1;
    let positionIndex = -1;
    let companyIndex = -1;

    // Явные подписи полей: «Должность: ...», «Компания: ...», «ФИО: ...»
    lines.forEach((line, index) => {
      if (used.has(index)) return;
      let match;
      if (!name && (match = line.match(LABEL_NAME_RE))) {
        name = match[1].trim();
        nameIndex = index;
        used.add(index);
      } else if (!position && (match = line.match(LABEL_POSITION_RE))) {
        position = match[1].trim();
        positionIndex = index;
        used.add(index);
      } else if (!company && (match = line.match(LABEL_COMPANY_RE))) {
        company = match[1].trim();
        companyIndex = index;
        used.add(index);
      }
    });

    // Должность по ключевым словам
    if (!position) {
      let bestScore = 0;
      for (let i = 0; i < lines.length; i += 1) {
        if (used.has(i) || !POSITION_RE.test(lines[i])) continue;
        let score = 5;
        const wordCount = lines[i].split(/\s+/).filter(Boolean).length;
        if (wordCount <= 6) score += 1;
        if (/(?:отдел|департамент|управлени|направлени|(?<![\p{L}])по\s+\p{L}+)/iu.test(lines[i])) score += 1;
        if (score > bestScore) {
          bestScore = score;
          position = lines[i];
          positionIndex = i;
        }
      }
      if (positionIndex >= 0) used.add(positionIndex);
    }

    // Компания по ключевым словам и юридическим формам
    if (!company) {
      let bestScore = 0;
      for (let i = 0; i < lines.length; i += 1) {
        if (used.has(i)) continue;
        const line = lines[i];
        if (!COMPANY_RE.test(line)) continue;
        let score = 4;
        if (/^(?:ооо|оао|зао|пао|ано|нко|ип)(?![\p{L}])/iu.test(line) || /[«»"]/.test(line)) score += 2;
        if (/^[A-ZА-ЯЁ0-9\s«»"'&.-]+$/.test(line)) score += 1;
        if (score > bestScore) {
          bestScore = score;
          company = line;
          companyIndex = i;
        }
      }
      if (companyIndex >= 0) used.add(companyIndex);
    }

    // Имя: только правдоподобные ФИО, без подстановки «чего угодно»
    if (!name) {
      let bestScore = 0;
      for (let i = 0; i < lines.length; i += 1) {
        if (used.has(i)) continue;
        const score = scoreNameCandidate(lines[i], i);
        if (score > bestScore) {
          bestScore = score;
          name = lines[i];
          nameIndex = i;
        }
      }
      if (nameIndex >= 0) used.add(nameIndex);
    }

    // Если должность не распознана по словарю — берём строку между именем и компанией
    if (!position && nameIndex >= 0) {
      const upperBound = companyIndex > nameIndex ? companyIndex : lines.length;
      for (let i = nameIndex + 1; i < upperBound; i += 1) {
        if (used.has(i)) continue;
        if (!isPlausiblePositionFallback(lines[i])) continue;
        position = lines[i];
        positionIndex = i;
        used.add(i);
        break;
      }
    }

    // Если компания не распознана — берём ближайшую подходящую строку после должности/имени, затем до неё
    if (!company) {
      const startAfter = positionIndex >= 0 ? positionIndex : nameIndex;
      if (startAfter >= 0) {
        for (let i = startAfter + 1; i < lines.length; i += 1) {
          if (used.has(i)) continue;
          if (!isPlausibleCompanyFallback(lines[i])) continue;
          company = lines[i];
          companyIndex = i;
          used.add(i);
          break;
        }
      }
      if (!company && positionIndex > 0) {
        for (let i = 0; i < positionIndex; i += 1) {
          if (used.has(i)) continue;
          if (!isPlausibleCompanyFallback(lines[i])) continue;
          company = lines[i];
          companyIndex = i;
          used.add(i);
          break;
        }
      }
    }

    const cleanup = (value) => String(value || '')
      .replace(/\s+/g, ' ')
      .replace(/^[-–—•·\s]+/, '')
      .replace(/[-–—•·\s]+$/, '')
      .trim();
    const correctCompanyOcr = (value) => cleanup(value)
      .replace(/(?<![\p{L}\p{N}])[ОO0]{3}(?![\p{L}\p{N}])/gu, 'ООО')
      .replace(/(?<![\p{L}\p{N}])[З3][АA][ОO0](?![\p{L}\p{N}])/gu, 'ЗАО')
      .replace(/(?<![\p{L}\p{N}])[П][АA][ОO0](?![\p{L}\p{N}])/gu, 'ПАО')
      .replace(/(?<![\p{L}\p{N}])[АA][НH][ОO0](?![\p{L}\p{N}])/gu, 'АНО');

    return {
      name: cleanup(normalizeMixedScript(name)),
      position: cleanup(normalizeMixedScript(position)),
      company: correctCompanyOcr(normalizeMixedScript(company)),
      phone: phone ? formatPhoneDisplay(phone) : '',
      email: email.trim(),
    };
  }

  // ---------- vCard ----------
  function vcardEscape(value) {
    return String(value || '')
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function splitName(fullName) {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { first: '', last: '' };
    if (parts.length === 1) return { first: parts[0], last: '' };
    return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
  }

  function buildVCard(contact) {
    const name = String(contact.name || '').trim();
    const position = String(contact.position || '').trim();
    const company = String(contact.company || '').trim();
    const phone = String(contact.phone || '').trim();
    const email = String(contact.email || '').trim();
    const { first, last } = splitName(name);
    const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
    if (name) {
      lines.push(`N;CHARSET=UTF-8:${vcardEscape(last)};${vcardEscape(first)};;;`);
      lines.push(`FN;CHARSET=UTF-8:${vcardEscape(name)}`);
    }
    if (position) lines.push(`TITLE;CHARSET=UTF-8:${vcardEscape(position)}`);
    if (company) lines.push(`ORG;CHARSET=UTF-8:${vcardEscape(company)}`);
    if (phone) lines.push(`TEL;TYPE=CELL,VOICE:${vcardEscape(phoneToE164(phone))}`);
    if (email) lines.push(`EMAIL;TYPE=INTERNET:${vcardEscape(email)}`);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    lines.push(`REV:${stamp}`);
    lines.push('END:VCARD');
    return lines.join('\r\n') + '\r\n';
  }

  function makeVCardFile(contact) {
    const name = String(contact.name || '').trim() || 'contact';
    const vcard = buildVCard(contact);
    return new File([vcard], `contact-${slugify(name, 'new')}.vcf`, { type: 'text/vcard' });
  }

  function downloadVCard(contact) {
    const file = makeVCardFile(contact);
    downloadBlob(file, file.name);
  }

  function canShareFile(file) {
    if (typeof navigator.share !== 'function') return false;
    if (typeof navigator.canShare !== 'function') return true;
    try {
      return navigator.canShare({ files: [file] });
    } catch (error) {
      return false;
    }
  }

  async function shareOrDownloadVCard(contact) {
    const file = makeVCardFile(contact);
    if (!window.isSecureContext) {
      downloadBlob(file, file.name);
      return { mode: 'downloaded', reason: 'insecure' };
    }
    if (typeof navigator.share !== 'function') {
      downloadBlob(file, file.name);
      return { mode: 'downloaded', reason: 'no-share' };
    }
    if (!canShareFile(file)) {
      downloadBlob(file, file.name);
      return { mode: 'downloaded', reason: 'files-unsupported' };
    }
    try {
      await navigator.share({ files: [file], title: 'Контакт: ' + (contact.name || 'визитка') });
      return { mode: 'shared' };
    } catch (error) {
      if (error && error.name === 'AbortError') return { mode: 'cancelled' };
      console.warn('Web Share не сработал, скачиваем .vcf:', error);
      downloadBlob(file, file.name);
      return { mode: 'downloaded', reason: 'share-failed' };
    }
  }

  function scanContact() {
    return {
      name: $('scanName').value.trim(),
      position: $('scanPosition').value.trim(),
      company: $('scanCompany').value.trim(),
      phone: $('scanPhone').value.trim(),
      email: $('scanEmail').value.trim(),
    };
  }

  function contactAsText(contact) {
    const lines = [];
    if (contact.name) lines.push(contact.name);
    if (contact.position) lines.push(contact.position);
    if (contact.company) lines.push(contact.company);
    if (contact.phone) lines.push('Телефон: ' + formatPhoneDisplay(contact.phone));
    if (contact.email) lines.push('Email: ' + contact.email);
    return lines.join('\n');
  }

  // ---------- Scan result UI ----------
  function resetRedirect() {
    if (state.redirectTimer) {
      window.clearTimeout(state.redirectTimer);
      state.redirectTimer = null;
    }
  }

  function showResultPanel() {
    const panel = $('scanResultPanel');
    panel.hidden = false;
    if (window.innerWidth < 960) {
      panel.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
    }
  }

  function clearResult() {
    resetRedirect();
    $('scanResultPanel').hidden = true;
    $('qrResultBody').hidden = true;
    $('textResultBody').hidden = true;
    $('contactResultBody').hidden = true;
    $('contactSavedNote').hidden = true;
    $('contactSavedNote').textContent = '';
  }

  function showQrResult(url) {
    resetRedirect();
    $('resultTitle').textContent = 'Ссылка найдена';
    $('qrResultBody').hidden = false;
    $('textResultBody').hidden = true;
    $('contactResultBody').hidden = true;
    $('qrResultUrl').textContent = url;
    $('qrOpenLink').href = url;
    showResultPanel();
  }

  function showTextResult(text) {
    $('resultTitle').textContent = 'Текст из QR-кода';
    $('qrResultBody').hidden = true;
    $('contactResultBody').hidden = true;
    $('textResultBody').hidden = false;
    $('qrTextContent').textContent = text;
    showResultPanel();
  }

  function showContactResult(parsed, rawText) {
    $('resultTitle').textContent = 'Похоже, это визитка';
    $('contactResultBody').hidden = false;
    $('qrResultBody').hidden = true;
    $('textResultBody').hidden = true;
    $('contactSavedNote').hidden = true;
    $('contactSavedNote').textContent = '';
    $('scanName').value = parsed.name || '';
    $('scanPosition').value = parsed.position || '';
    $('scanCompany').value = parsed.company || '';
    $('scanPhone').value = parsed.phone || '';
    $('scanEmail').value = parsed.email || '';
    $('rawOcrText').textContent = rawText || '';
    const details = document.querySelector('.raw-ocr');
    if (details) details.open = false;
    showResultPanel();
  }

  function handleQrText(raw) {
    const clean = String(raw || '').trim();
    if (!clean) {
      setScanStatus('QR-код распознан, но он пустой.', 'error');
      return;
    }
    const candidate = /^www\./i.test(clean) ? 'https://' + clean : clean;
    if (/^https?:\/\//i.test(candidate) && isHttpUrl(candidate)) {
      const url = new URL(candidate).href;
      showQrResult(url);
      setScanStatus('QR-код распознан. Открываем сайт…', 'success');
      resetRedirect();
      state.redirectTimer = window.setTimeout(() => {
        window.location.href = url;
      }, 700);
      return;
    }
    showTextResult(clean);
    setScanStatus('QR-код распознан, но в нём текст, а не ссылка.', 'info');
  }

  async function handleScan() {
    if (state.busy) return;
    resetRedirect();
    clearResult();
    setProgressVisible(false);

    const source = state.uploadedSource || (state.cameraOn && $('cameraVideo').readyState >= 2 ? $('cameraVideo') : null);
    if (!source) {
      setScanStatus('Сначала включите камеру или загрузите фото визитки / QR-кода.', 'error');
      $('toggleCamera').focus();
      return;
    }

    setBusy(true);
    setScanStatus('Ищем QR-код…', 'info');
    try {
      const qrText = findQrInSource(source);
      if (qrText) {
        handleQrText(qrText);
        return;
      }

      setScanStatus('QR-код не найден. Распознаём текст визитки…', 'info');
      setProgress(0, 'Готовим OCR…');
      const { text, confidence } = await recognizeText(source);
      setProgressVisible(false);

      if (!text || text.length < 3) {
        setScanStatus('Текст не найден. Попробуйте сфотографировать визитку ближе и ровнее или загрузите другое фото.', 'error');
        return;
      }
      const parsed = parseBusinessCard(text);
      showContactResult(parsed, text);
      const conf = confidence ? ` (уверенность OCR ${Math.round(confidence)}%)` : '';
      setScanStatus(`Визитка распознана${conf}. Проверьте поля и добавьте контакт.`, 'success');
    } catch (error) {
      console.error('Scan error:', error);
      setProgressVisible(false);
      setScanStatus('Не удалось обработать изображение. Попробуйте другой кадр или обновите страницу.', 'error');
    } finally {
      setBusy(false);
    }
  }

  // ---------- Tabs and navigation ----------
  function switchView(view, options = {}) {
    if (view !== 'card' && view !== 'scanner') view = 'card';
    state.view = view;
    const isCard = view === 'card';
    $('view-card').hidden = !isCard;
    $('view-scanner').hidden = isCard;
    document.querySelectorAll('.tab').forEach((tab) => {
      const active = tab.dataset.view === view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    if (isCard) stopCamera();
    const hash = '#' + view;
    if (window.location.hash !== hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search + hash);
    }
    if (!options.silentScroll) {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
    if (options.focusTab) {
      const activeTab = document.querySelector('.tab.is-active');
      if (activeTab) activeTab.focus();
    }
  }

  // ---------- Event bindings ----------
  function bindEvents() {
    Object.keys(fields).forEach((key) => {
      const input = fields[key];
      input.addEventListener('input', () => {
        updatePreview();
        saveDraftSoon();
      });
      input.addEventListener('blur', () => {
        touched.add(key);
        if (key === 'phone') formatPhoneInput();
        if (key === 'site') {
          const normalized = normalizeUrl(input.value);
          if (normalized) input.value = normalized;
        }
        updatePreview();
      });
    });

    $('cardForm').addEventListener('submit', (event) => {
      event.preventDefault();
      Object.keys(fields).forEach((key) => touched.add(key));
      const errors = validateCard(collectCard());
      updatePreview({ showAllErrors: true });
      const firstErrorKey = Object.keys(errors)[0];
      if (firstErrorKey) {
        fields[firstErrorKey].focus();
        return;
      }
      state.editorSnapshot = null;
      saveDraftNow();
      closeEditor();
      $('cardPanel').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      toast('Визитка сохранена');
    });

    $('cardForm').addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.editorOpen) {
        event.preventDefault();
        cancelEdit();
      }
    });

    $('editCardBtn').addEventListener('click', openEditor);
    $('cancelEdit').addEventListener('click', cancelEdit);
    $('fillSample').addEventListener('click', fillSample);
    $('clearCard').addEventListener('click', clearCard);

    $('downloadQr').addEventListener('click', () => {
      if (!state.currentQrUrl) return;
      const canvas = $('qrCanvas');
      canvas.toBlob((blob) => {
        if (!blob) {
          toast('Не удалось сохранить QR');
          return;
        }
        downloadBlob(blob, `qr-${slugify(siteLabel(state.currentQrUrl), 'site')}.png`);
        toast('QR-код скачан');
      }, 'image/png');
    });

    $('copyUrl').addEventListener('click', () => copyText(state.currentQrUrl, 'Ссылка скопирована'));
    $('copyCardText').addEventListener('click', () => copyText(cardAsText(), 'Текст визитки скопирован'));

    document.querySelectorAll('.tab').forEach((tab) => {
      tab.addEventListener('click', () => switchView(tab.dataset.view));
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        const next = state.view === 'card' ? 'scanner' : 'card';
        switchView(next, { focusTab: true, silentScroll: true });
      });
    });
    document.querySelector('.brand').addEventListener('click', (event) => {
      event.preventDefault();
      switchView('card');
    });
    window.addEventListener('hashchange', () => {
      const view = window.location.hash === '#scanner' ? 'scanner' : 'card';
      if (view !== state.view) switchView(view, { silentScroll: true });
    });
    window.addEventListener('scroll', () => {
      document.querySelector('.site-header').classList.toggle('is-scrolled', window.scrollY > 8);
    }, { passive: true });

    $('toggleCamera').addEventListener('click', () => {
      if (state.cameraStarting) return;
      if (state.cameraOn) {
        stopCamera();
        setScanStatus('Камера выключена. Можно загрузить фото или включить камеру снова.', 'info');
      } else {
        startCamera();
      }
    });
    $('galleryInput').addEventListener('change', (event) => handleFileInput(event.target));
    $('cameraInput').addEventListener('change', (event) => handleFileInput(event.target));
    $('scanButton').addEventListener('click', handleScan);

    $('clearResult').addEventListener('click', clearResult);
    $('qrCopyText').addEventListener('click', () => copyText($('qrResultUrl').textContent, 'Ссылка скопирована'));
    $('copyQrText').addEventListener('click', () => copyText($('qrTextContent').textContent, 'Текст скопирован'));
    $('copyContactBtn').addEventListener('click', () => copyText(contactAsText(scanContact()), 'Контакт скопирован'));

    $('scanPhone').addEventListener('blur', () => {
      const input = $('scanPhone');
      const formatted = formatPhoneDisplay(input.value);
      if (formatted && formatted !== input.value) input.value = formatted;
    });

    $('addContactBtn').addEventListener('click', async () => {
      const contact = scanContact();
      if (!contact.name && !contact.phone) {
        setScanStatus('Добавьте хотя бы имя или телефон, чтобы сохранить контакт.', 'error');
        ($('scanName').value ? $('scanPhone') : $('scanName')).focus();
        return;
      }
      if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(contact.email)) {
        setScanStatus('Проверьте email перед добавлением контакта.', 'error');
        $('scanEmail').focus();
        return;
      }
      const button = $('addContactBtn');
      if (button.disabled) return;
      button.disabled = true;
      let result;
      try {
        result = await shareOrDownloadVCard(contact);
      } finally {
        button.disabled = false;
      }
      const note = $('contactSavedNote');
      if (result.mode === 'shared') {
        note.textContent = 'Контакт передан в системное меню «Поделиться». Выберите «Контакты» или другое приложение и подтвердите сохранение.';
        note.className = 'status success';
        toast('Выберите «Контакты» в меню «Поделиться»');
      } else if (result.mode === 'cancelled') {
        note.textContent = 'Сохранение контакта отменено.';
        note.className = 'status';
        toast('Сохранение отменено');
      } else {
        const reasons = {
          insecure: 'Web Share работает только по HTTPS или на localhost',
          'no-share': 'этот браузер не поддерживает Web Share',
          'files-unsupported': 'этот браузер не умеет передавать .vcf через «Поделиться»',
          'share-failed': 'системное меню «Поделиться» не открылось',
        };
        const reason = reasons[result.reason] || 'Web Share недоступен';
        note.textContent = `Web Share недоступен: ${reason}. Файл .vcf скачан — откройте его на телефоне, чтобы добавить контакт.`;
        note.className = 'status info';
        toast('Контакт .vcf скачан');
      }
      note.hidden = false;
      note.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopCamera();
    });
  }

  function init() {
    loadDraft();
    state.editorOpen = false;
    $('cardForm').hidden = true;
    $('editCardBtn').setAttribute('aria-expanded', 'false');
    bindEvents();
    const initialView = window.location.hash === '#scanner' ? 'scanner' : 'card';
    switchView(initialView, { silentScroll: true });
    updatePreview();
  }

  // Небольшой публичный API для отладки и автотестов
  window.VizitkaApp = {
    buildVCard,
    parseBusinessCard,
    normalizeUrl,
    formatPhoneDisplay,
    phoneToE164,
    initialsFromName,
    state,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
