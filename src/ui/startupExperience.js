const STAGES = Object.freeze({
  'interface-visible': { index: 1, label: 'Interface inicial', message: 'Preparando a interface de entrada...' },
  'device-capabilities': { index: 2, label: 'Diagnóstico do dispositivo', message: 'Analisando os recursos disponíveis do aparelho...' },
  'input-modes': { index: 3, label: 'Controles', message: 'Preparando os modos de controle...' }
});

export function getStartupProgressPresentation(snapshot = {}) {
  const status = typeof snapshot.status === 'string' ? snapshot.status : 'created';
  const rawProgress = Number(snapshot.progress);
  const progress = Number.isFinite(rawProgress)
    ? Math.max(0, Math.min(100, Math.round(rawProgress)))
    : 0;
  const stage = STAGES[snapshot.currentStage];

  if (status === 'ready') {
    return {
      progress,
      stageLabel: 'Sistemas prontos',
      stageCounter: '03 / 03',
      statusLabel: 'Preparação concluída. A experiência de entrada está pronta.',
      state: 'ready'
    };
  }

  if (status === 'failed') {
    return {
      progress,
      stageLabel: 'Inicialização interrompida',
      stageCounter: '-- / 03',
      statusLabel: 'Não foi possível concluir uma etapa obrigatória.',
      state: 'failed'
    };
  }

  return {
    progress,
    stageLabel: stage?.label || 'Aguardando inicialização',
    stageCounter: stage ? String(stage.index).padStart(2, '0') + ' / 03' : '00 / 03',
    statusLabel: stage?.message || 'Preparando os sistemas de entrada...',
    state: status
  };
}

export function getStartupSlideCopy(slide = {}) {
  return {
    eyebrow: slide.eyebrow || 'TRANSMISSÃO DE BORDO',
    titlePrimary: slide.titlePrimary || 'Uma galáxia',
    titleAccent: slide.titleAccent || 'à sua espera.',
    description: slide.description || 'Explore novos destinos no universo Star Frontier.'
  };
}

export function createStartupExperience({
  documentRef,
  slideIntervalMs = 7200,
  autoRotate = true
} = {}) {
  if (!documentRef?.getElementById) {
    throw new TypeError('A experiência inicial precisa de um documento válido.');
  }

  const screen = documentRef.getElementById('loading-screen');
  const slides = Array.from(screen?.querySelectorAll('[data-startup-slide]') || []);
  const indicators = Array.from(screen?.querySelectorAll('[data-startup-slide-select]') || []);
  const progressFill = documentRef.getElementById('loading-progress-fill');
  const progressValue = documentRef.getElementById('loading-progress-value');
  const progressTrack = documentRef.getElementById('loading-progress');
  const statusLabel = documentRef.getElementById('loading-status');
  const stageLabel = documentRef.getElementById('loading-stage-name');
  const stageCounter = documentRef.getElementById('loading-stage-counter');
  const slideEyebrow = documentRef.getElementById('loading-slide-eyebrow');
  const slideTitlePrimary = documentRef.getElementById('loading-slide-title-primary');
  const slideTitleAccent = documentRef.getElementById('loading-slide-title-accent');
  const slideDescription = documentRef.getElementById('loading-slide-description');

  let activeSlide = 0;
  let slideTimer = null;

  function setSlide(index) {
    if (slides.length === 0) return;
    activeSlide = ((index % slides.length) + slides.length) % slides.length;

    slides.forEach((slide, slideIndex) => {
      const active = slideIndex === activeSlide;
      slide.classList.toggle('is-active', active);
      slide.setAttribute('aria-hidden', String(!active));
    });

    const copy = getStartupSlideCopy(slides[activeSlide]?.dataset);
    if (slideEyebrow) slideEyebrow.textContent = copy.eyebrow;
    if (slideTitlePrimary) slideTitlePrimary.textContent = copy.titlePrimary;
    if (slideTitleAccent) slideTitleAccent.textContent = copy.titleAccent;
    if (slideDescription) slideDescription.textContent = copy.description;

    indicators.forEach((indicator, indicatorIndex) => {
      const active = indicatorIndex === activeSlide;
      indicator.classList.toggle('is-active', active);
      indicator.setAttribute('aria-pressed', String(active));
    });
  }

  function stop() {
    if (slideTimer !== null) {
      clearInterval(slideTimer);
      slideTimer = null;
    }
  }

  function start() {
    stop();
    if (!screen) return;
    screen.dataset.bootState = 'running';
    setSlide(0);

    const reducedMotion = documentRef.defaultView
      ?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    if (autoRotate && !reducedMotion && slides.length > 1) {
      slideTimer = setInterval(() => setSlide(activeSlide + 1), Math.max(3500, slideIntervalMs));
    }
  }

  function updateProgress(snapshot) {
    const presentation = getStartupProgressPresentation(snapshot);
    if (screen) screen.dataset.bootState = presentation.state;
    if (progressFill) progressFill.style.width = presentation.progress + '%';
    if (progressValue) progressValue.textContent = presentation.progress + '%';
    if (progressTrack) progressTrack.setAttribute('aria-valuenow', String(presentation.progress));
    if (statusLabel) statusLabel.textContent = presentation.statusLabel;
    if (stageLabel) stageLabel.textContent = presentation.stageLabel;
    if (stageCounter) stageCounter.textContent = presentation.stageCounter;
    return presentation;
  }

  indicators.forEach((indicator, index) => {
    indicator.addEventListener('click', () => setSlide(index));
  });

  return Object.freeze({ start, stop, setSlide, updateProgress });
}
