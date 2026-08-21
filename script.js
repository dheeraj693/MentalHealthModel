(() => {
  "use strict";

  /* ========================================================================
     CONFIGURATION
     ======================================================================== */
  const API_BASE = "https://mental-health-model-1-eahm.onrender.com";
  const PREDICT_URL = `${API_BASE}/predict`;

  const FIELD_RULES = {
    age: { type: "number", min: 10, max: 100, required: true },
    gender: { type: "select", required: true },
    country: { type: "text", required: true },
    academic_level: { type: "select", required: true },
    most_used_platform: { type: "select", required: true },
    purpose_of_use: { type: "select", required: true },
    avg_daily_usage_hours: { type: "number", min: 0, max: 24, required: true },
    daily_unlocks: { type: "number", min: 0, max: Infinity, required: true },
    study_hours: { type: "number", min: 0, max: 24, required: true },
    physical_activity_hours: { type: "number", min: 0, max: 24, required: true },
    sleep_hours_per_night: { type: "number", min: 0, max: 24, required: true },
    stress_level: { type: "hidden-select", required: true },
  };

  const FIELD_LABELS = {
    age: "Age",
    gender: "Gender",
    country: "Country",
    academic_level: "Academic level",
    most_used_platform: "Most-used platform",
    purpose_of_use: "Primary purpose",
    avg_daily_usage_hours: "Average daily screen time",
    daily_unlocks: "Daily phone unlocks",
    study_hours: "Study hours",
    physical_activity_hours: "Physical activity",
    sleep_hours_per_night: "Sleep",
    stress_level: "Stress level",
  };

  const GAUGE_PATH_LENGTH = 283;
  const GAUGE_CENTER = { x: 110, y: 120 };
  const GAUGE_RADIUS = 90;

  /* ========================================================================
     DOM REFERENCES
     ======================================================================== */
  const form = document.getElementById("predict-form");
  const submitBtn = document.getElementById("submit-btn");
  const stressGroup = document.getElementById("stress_level_group");
  const stressHiddenInput = document.getElementById("stress_level");
  const stressOptions = Array.from(stressGroup.querySelectorAll(".stress-option"));

  const states = {
    idle: document.getElementById("state-idle"),
    loading: document.getElementById("state-loading"),
    result: document.getElementById("state-result"),
    error: document.getElementById("state-error"),
  };

  const gaugeFill = document.getElementById("gauge-fill");
  const gaugeTicksGroup = document.getElementById("gauge-ticks");
  const scoreNumberEl = document.getElementById("score-number");
  const scoreBandEl = document.getElementById("score-band");
  const scoreContextEl = document.getElementById("score-context");
  const resultRhythmPath = document.getElementById("result-rhythm-path");
  const insightsGrid = document.getElementById("insights-grid");

  const errorMessageEl = document.getElementById("error-message");
  const errorDetailText = document.getElementById("error-detail-text");
  const resetBtn = document.getElementById("reset-btn");
  const errorRetryBtn = document.getElementById("error-retry-btn");

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let isSubmitting = false;
  let lastPayload = null;

  /* ========================================================================
     INITIALIZATION
     ======================================================================== */
  function initialize() {
    form.addEventListener("submit", handleSubmit);
    resetBtn.addEventListener("click", resetResult);
    errorRetryBtn.addEventListener("click", retryLastSubmission);

    stressOptions.forEach((btn) => {
      btn.addEventListener("click", () => selectStress(btn.dataset.value));
      btn.addEventListener("keydown", handleStressKeydown);
    });

    Array.from(form.elements).forEach((el) => {
      if (!el.id || !FIELD_RULES[el.id]) return;
      el.addEventListener("input", () => clearFieldError(el.id));
      el.addEventListener("change", () => clearFieldError(el.id));
    });

    drawGaugeTicks();
    showState("idle");
  }

  /* ========================================================================
     STRESS SELECTOR
     ======================================================================== */
  function selectStress(value) {
    stressOptions.forEach((btn) => {
      const isSelected = btn.dataset.value === value;
      btn.setAttribute("aria-checked", String(isSelected));
    });
    stressHiddenInput.value = value;
    clearFieldError("stress_level");
  }

  function handleStressKeydown(event) {
    const currentIndex = stressOptions.indexOf(event.target);
    let nextIndex = null;

    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % stressOptions.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (currentIndex - 1 + stressOptions.length) % stressOptions.length;
    } else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      selectStress(event.target.dataset.value);
      return;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      stressOptions[nextIndex].focus();
      selectStress(stressOptions[nextIndex].dataset.value);
    }
  }

  /* ========================================================================
     VALIDATION
     ======================================================================== */
  function collectPayload() {
    return {
      age: Number(document.getElementById("age").value),
      gender: document.getElementById("gender").value,
      country: document.getElementById("country").value.trim(),
      academic_level: document.getElementById("academic_level").value,
      most_used_platform: document.getElementById("most_used_platform").value,
      purpose_of_use: document.getElementById("purpose_of_use").value,
      avg_daily_usage_hours: Number(document.getElementById("avg_daily_usage_hours").value),
      daily_unlocks: Number(document.getElementById("daily_unlocks").value),
      study_hours: Number(document.getElementById("study_hours").value),
      physical_activity_hours: Number(document.getElementById("physical_activity_hours").value),
      sleep_hours_per_night: Number(document.getElementById("sleep_hours_per_night").value),
      stress_level: stressHiddenInput.value,
    };
  }

  function validatePayload(payload) {
    const errors = {};

    Object.entries(FIELD_RULES).forEach(([field, rule]) => {
      const value = payload[field];

      if (rule.type === "number") {
        const raw = document.getElementById(field).value;
        if (raw === "" || Number.isNaN(value)) {
          errors[field] = `${FIELD_LABELS[field]} is required.`;
        } else if (value < rule.min || value > rule.max) {
          errors[field] = rule.max === Infinity
            ? `${FIELD_LABELS[field]} must be ${rule.min} or greater.`
            : `${FIELD_LABELS[field]} must be between ${rule.min} and ${rule.max}.`;
        }
      } else if (rule.type === "select" || rule.type === "hidden-select") {
        if (!value) {
          errors[field] = `Please choose a ${FIELD_LABELS[field].toLowerCase()}.`;
        }
      } else if (rule.type === "text") {
        if (!value) {
          errors[field] = `${FIELD_LABELS[field]} is required.`;
        }
      }
    });

    return errors;
  }

  function setFieldError(fieldId, message) {
    const errorEl = document.getElementById(`${fieldId}-error`);
    const wrapper = fieldId === "stress_level"
      ? document.querySelector(".field--stress")
      : document.getElementById(fieldId)?.closest(".field");

    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }
    if (wrapper) wrapper.classList.add("has-error");
  }

  function clearFieldError(fieldId) {
    const errorEl = document.getElementById(`${fieldId}-error`);
    const wrapper = fieldId === "stress_level"
      ? document.querySelector(".field--stress")
      : document.getElementById(fieldId)?.closest(".field");

    if (errorEl) {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
    if (wrapper) wrapper.classList.remove("has-error");
  }

  function clearAllErrors() {
    Object.keys(FIELD_RULES).forEach(clearFieldError);
  }

  function applyServerValidationErrors(detail) {
    if (!Array.isArray(detail)) return false;
    let firstField = null;

    detail.forEach((item) => {
      const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null;
      if (field && FIELD_RULES[field]) {
        setFieldError(field, item.msg || `${FIELD_LABELS[field]} is invalid.`);
        if (!firstField) firstField = field;
      }
    });

    if (firstField) {
      const el = document.getElementById(firstField);
      if (el) el.focus();
      return true;
    }
    return false;
  }

  /* ========================================================================
     STATE MANAGEMENT
     ======================================================================== */
  function showState(name) {
    Object.entries(states).forEach(([key, el]) => {
      el.hidden = key !== name;
    });
  }

  function setSubmitting(submitting) {
    isSubmitting = submitting;
    submitBtn.disabled = submitting;
    submitBtn.classList.toggle("is-loading", submitting);
  }

  /* ========================================================================
     FORM SUBMIT
     ======================================================================== */
  function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    clearAllErrors();
    const payload = collectPayload();
    const errors = validatePayload(payload);

    if (Object.keys(errors).length > 0) {
      const firstField = Object.keys(errors)[0];
      Object.entries(errors).forEach(([field, message]) => setFieldError(field, message));
      const el = document.getElementById(firstField);
      if (el) el.focus();
      return;
    }

    lastPayload = payload;
    predict(payload);
  }

  function retryLastSubmission() {
    if (lastPayload) {
      predict(lastPayload);
    } else {
      showState("idle");
    }
  }

  /* ========================================================================
     API
     ======================================================================== */
  async function predict(payload) {
    setSubmitting(true);
    showState("loading");

    try {
      const response = await fetch(PREDICT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      let data = null;
      try {
        data = await response.json();
      } catch (parseErr) {
        throw new ApiError(
          "The server sent back a response we couldn't read.",
          `Invalid JSON response (status ${response.status}).`
        );
      }

      if (!response.ok) {
        handleApiError(response.status, data);
        return;
      }

      const score = extractScore(data);
      if (score === null) {
        throw new ApiError(
          "The prediction server responded, but no wellness score was included.",
          `Missing 'predicted_mental_health_score' in response: ${safeStringify(data)}`
        );
      }

      renderResult(score, payload);
    } catch (err) {
      if (err instanceof ApiError) {
        renderError(err.userMessage, err.detail);
      } else {
        renderError(
          "Unable to connect to the prediction server. Please make sure the FastAPI backend is running at " +
            API_BASE + ".",
          String(err && err.message ? err.message : err)
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  class ApiError extends Error {
    constructor(userMessage, detail) {
      super(userMessage);
      this.userMessage = userMessage;
      this.detail = detail;
    }
  }

  function handleApiError(status, data) {
    if (status === 422) {
      const detail = data && data.detail;
      const applied = applyServerValidationErrors(detail);
      if (applied) {
        showState("idle");
        return;
      }
      throw new ApiError(
        "Some of your answers couldn't be validated by the server.",
        safeStringify(data)
      );
    }

    const messages = {
      400: "The prediction server couldn't process this request.",
      404: "The prediction endpoint could not be found on the server.",
      500: "The prediction server ran into an internal error.",
    };

    throw new ApiError(
      messages[status] || `The prediction server returned an unexpected error (status ${status}).`,
      safeStringify(data)
    );
  }

  function extractScore(data) {
    if (!data || typeof data.predicted_mental_health_score !== "number") return null;
    if (Number.isNaN(data.predicted_mental_health_score)) return null;
    return clamp(data.predicted_mental_health_score, 0, 10);
  }

  function safeStringify(value) {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /* ========================================================================
     GAUGE
     ======================================================================== */
  function drawGaugeTicks() {
    const values = [0, 2, 4, 6, 8, 10];
    const fragment = document.createDocumentFragment();

    values.forEach((v) => {
      const angleDeg = 180 - (v / 10) * 180;
      const angleRad = (angleDeg * Math.PI) / 180;
      const outerR = GAUGE_RADIUS + 8;
      const innerR = GAUGE_RADIUS - 4;

      const x1 = GAUGE_CENTER.x + innerR * Math.cos(angleRad);
      const y1 = GAUGE_CENTER.y - innerR * Math.sin(angleRad);
      const x2 = GAUGE_CENTER.x + outerR * Math.cos(angleRad);
      const y2 = GAUGE_CENTER.y - outerR * Math.sin(angleRad);

      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", x1.toFixed(2));
      line.setAttribute("y1", y1.toFixed(2));
      line.setAttribute("x2", x2.toFixed(2));
      line.setAttribute("y2", y2.toFixed(2));
      fragment.appendChild(line);
    });

    gaugeTicksGroup.appendChild(fragment);
  }

  function updateGauge(score) {
    const ratio = clamp(score, 0, 10) / 10;
    const offset = GAUGE_PATH_LENGTH * (1 - ratio);
    gaugeFill.style.strokeDashoffset = String(offset);

    const band = getScoreBand(score);
    gaugeFill.style.stroke = `var(--${band.colorVar})`;
  }

  /* ========================================================================
     SCORE ANIMATION
     ======================================================================== */
  function animateScore(targetScore, onComplete) {
    if (prefersReducedMotion) {
      scoreNumberEl.textContent = targetScore.toFixed(2);
      updateGauge(targetScore);
      if (onComplete) onComplete();
      return;
    }

    const duration = 950;
    const start = performance.now();

    function tick(now) {
      const elapsed = now - start;
      const progress = clamp(elapsed / duration, 0, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = targetScore * eased;

      scoreNumberEl.textContent = current.toFixed(2);
      updateGauge(current);

      if (progress < 1) {
        requestAnimationFrame(tick);
      } else {
        scoreNumberEl.textContent = targetScore.toFixed(2);
        updateGauge(targetScore);
        if (onComplete) onComplete();
      }
    }

    requestAnimationFrame(tick);
  }

  /* ========================================================================
     SCORE BANDS
     ======================================================================== */
  function getScoreBand(score) {
    if (score < 4) {
      return {
        key: "strained",
        label: "SIGNAL: STRAINED",
        colorVar: "danger",
        context:
          "Your responses suggest some areas of strain. Small changes in sleep, activity, or screen habits may support a more balanced routine.",
      };
    }
    if (score < 7) {
      return {
        key: "balanced",
        label: "SIGNAL: BALANCED",
        colorVar: "warning",
        context:
          "Your daily rhythm looks fairly balanced, with some room to improve recovery and routine.",
      };
    }
    return {
      key: "strong",
      label: "SIGNAL: STRONG",
      colorVar: "success",
      context:
        "Your responses suggest a generally well-supported daily rhythm across sleep, activity, study, and digital habits.",
    };
  }

  function renderRhythmWave(band) {
    const shapes = {
      strained: "M0,30 L20,30 L28,8 L36,50 L44,14 L52,44 L60,26 L80,32 L96,10 L112,48 L128,30 L300,30",
      balanced: "M0,30 L40,30 L56,18 L72,40 L88,24 L104,34 L120,30 L300,30",
      strong: "M0,30 Q75,22 150,30 T300,30",
    };
    resultRhythmPath.setAttribute("d", shapes[band.key] || shapes.balanced);
  }

  /* ========================================================================
     RESULT
     ======================================================================== */
  function renderResult(score, payload) {
    const band = getScoreBand(score);

    scoreBandEl.textContent = band.label;
    scoreBandEl.className = `score-band score-band--${band.key}`;
    scoreContextEl.textContent = band.context;

    renderInsights(payload);
    showState("result");

    scoreNumberEl.textContent = "0.00";
    updateGauge(0);
    animateScore(score, () => renderRhythmWave(band));
  }

  function renderInsights(payload) {
    const items = [
      { label: "Sleep", value: `${formatHours(payload.sleep_hours_per_night)} hrs` },
      { label: "Screen Time", value: `${formatHours(payload.avg_daily_usage_hours)} hrs` },
      { label: "Study", value: `${formatHours(payload.study_hours)} hrs` },
      { label: "Physical Activity", value: `${formatHours(payload.physical_activity_hours)} hrs` },
      { label: "Daily Unlocks", value: `${payload.daily_unlocks}` },
      { label: "Stress", value: payload.stress_level },
    ];

    insightsGrid.textContent = "";
    const fragment = document.createDocumentFragment();

    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "insight-card";

      const label = document.createElement("span");
      label.className = "insight-card__label";
      label.textContent = item.label;

      const value = document.createElement("span");
      value.className = "insight-card__value";
      value.textContent = item.value;

      card.appendChild(label);
      card.appendChild(value);
      fragment.appendChild(card);
    });

    insightsGrid.appendChild(fragment);
  }

  function formatHours(value) {
    return Number(value).toFixed(1);
  }

  /* ========================================================================
     ERROR
     ======================================================================== */
  function renderError(message, detail) {
    errorMessageEl.textContent = message;
    errorDetailText.textContent = detail || "No further details available.";
    showState("error");
  }

  /* ========================================================================
     RESET
     ======================================================================== */
  function resetResult() {
    form.reset();
    clearAllErrors();
    stressOptions.forEach((btn) => btn.setAttribute("aria-checked", "false"));
    stressHiddenInput.value = "";
    scoreNumberEl.textContent = "0.00";
    updateGauge(0);
    showState("idle");
    const firstField = document.getElementById("age");
    if (firstField) firstField.focus();
  }

  /* ========================================================================
     BOOT
     ======================================================================== */
  document.addEventListener("DOMContentLoaded", initialize);
})();
