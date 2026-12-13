(function () {
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function clamp01(x) { return clamp(x, 0, 1); }
  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }

  function parseParams() {
    const out = {};
    const merge = (str) => {
      if (!str) return;
      const clean = str.replace(/^[?#]+/, '');
      if (!clean) return;
      for (const part of clean.split('&')) {
        if (!part) continue;
        const idx = part.indexOf('=');
        const k = decodeURIComponent(idx >= 0 ? part.slice(0, idx) : part);
        const v = idx >= 0 ? decodeURIComponent(part.slice(idx + 1)) : '1';
        out[k] = v;
      }
    };
    merge(window.location.search);
    merge(window.location.hash);
    return out;
  }

  function injectBaseStyles(isEmbed) {
    if (document.getElementById('pw-stage-css')) return;
    const style = document.createElement('style');
    style.id = 'pw-stage-css';
    style.textContent = `
      * { box-sizing: border-box; }
      html, body {
        margin: 0; padding: 0; width: 100%; height: 100%;
        background: #14191f; color: #eef2f6;
        font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
        overflow: hidden;
      }
      .pw-wrap {
        display: flex; flex-direction: column; width: 100%; height: 100%;
        padding: ${isEmbed ? '0' : '8px 12px'}; gap: ${isEmbed ? '0' : '8px'};
        user-select: none;
      }
      .pw-bar {
        display: ${isEmbed ? 'none' : 'flex'}; flex-wrap: wrap; align-items: center;
        justify-content: space-between; gap: 6px; padding-bottom: 6px;
        border-bottom: 1px solid #2e3945; font-size: 12px;
      }
      .pw-grp { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
      .pw-bar button {
        background: #1d252e; color: #d5dfe8; border: 1px solid #384654; border-radius: 5px;
        padding: 4px 9px; font-size: 12px; font-weight: 500; cursor: pointer;
      }
      .pw-bar button:hover { border-color: #d4a64a; color: #fff; }
      .pw-bar button.active { background: #d4a64a; color: #12161c; border-color: #f4d88c; font-weight: 700; }
      .pw-bar button.on { background: #293440; color: #f4e6c2; border-color: #d4a64a; }
      .pw-stage {
        position: relative; flex: 1; min-height: 0; width: 100%; height: 100%;
        display: flex; align-items: center; justify-content: center;
        background: #14191f; overflow: hidden;
      }
      canvas.pixel-canvas {
        image-rendering: pixelated;
        image-rendering: crisp-edges;
        width: 100%; height: 100%;
        display: block;
        object-fit: contain;
        cursor: grab;
        touch-action: none;
      }
      canvas.pixel-canvas:active { cursor: grabbing; }
      .pw-hud {
        pointer-events: none; position: absolute; padding: 4px 9px; border-radius: 5px;
        background: rgba(10, 14, 20, 0.74); border: 1px solid rgba(200, 165, 90, 0.42);
        font-size: 12px; line-height: 1.35;
      }
      .pw-hud-tl { top: 8px; left: 8px; color: #f3e6c4; max-width: 68%; }
      .pw-hud-tr { top: 8px; right: 8px; color: #dce7f2; font-family: monospace; }
      .pw-hud-bl { bottom: 8px; left: 8px; color: #9fb2c4; font-size: 11px; border-color: rgba(120,145,170,0.34); }
    `;
    document.head.appendChild(style);
  }

  // Reusable gravity-driven upward launch + 360-degree double-sided flip module
  // Shared by upward_launch_preview.html and tactical_combat_preview.html (pierce primary hit)
  function evalUpwardLaunch(t, opts) {
    const cfg = Object.assign({
      mode: 'eruption', // 'eruption' | 'shockwave' | 'shatter' | 'pierce_flip'
      g: 24,
      baseX: 0,
      baseY: 0,
      baseZ: 0.14,
      peakZ: null,
      knockX: null,
      knockY: null,
      flipSign: null,
      shatterDur: 0.62
    }, opts || {});

    const g = Math.max(4, cfg.g);
    const mode = cfg.mode;
    const isShock = mode === 'shockwave';
    const isShatter = mode === 'shatter';
    const isPierce = mode === 'pierce_flip';

    const peakZ = cfg.peakZ != null ? cfg.peakZ : (isShock ? 1.85 : (isPierce ? 1.80 : 2.05));
    const knockX = cfg.knockX != null ? cfg.knockX : (isShock ? 0.52 : 0);
    const knockY = cfg.knockY != null ? cfg.knockY : (isShock ? 0.48 : (isPierce ? 0.24 : 0));
    const flipSign = cfg.flipSign != null ? cfg.flipSign : (isPierce ? -1 : 1);

    const T_AIR = Math.sqrt((8 * peakZ) / g);
    const bounceH = peakZ * 0.11;
    const T_BOUNCE = Math.sqrt((8 * bounceH) / g);
    const T_SHATTER = cfg.shatterDur;
    const T_ACTIVE = T_AIR + (isShatter ? T_SHATTER : T_BOUNCE);

    if (t < 0) {
      return {
        T_AIR, T_BOUNCE, T_SHATTER, T_ACTIVE,
        phase: 'idle',
        gx: cfg.baseX, gy: cfg.baseY, gz: cfg.baseZ,
        pitchX: 0, rollY: 0, yawZ: 0,
        flash: 0, blastP: -1, landP: -1, shatterT: -1, shake: 0,
        cardVisible: true
      };
    }

    if (t < T_AIR) {
      const u = t / T_AIR;
      const gz = cfg.baseZ + peakZ * 4 * u * (1 - u);
      const disp = Math.sin(u * Math.PI * 0.85);
      const gx = cfg.baseX + knockX * disp;
      const gy = cfg.baseY + knockY * disp;

      let pitchX, rollY, yawZ;
      if (isShock) {
        pitchX = flipSign * u * Math.PI * 2;
        rollY = Math.sin(u * Math.PI) * 0.55;
        yawZ = Math.sin(u * Math.PI) * 0.35;
      } else if (isShatter) {
        pitchX = flipSign * u * Math.PI * 1.55;
        rollY = u * 0.48;
        yawZ = 0;
      } else if (isPierce) {
        pitchX = flipSign * u * Math.PI * 2;
        rollY = Math.sin(u * Math.PI) * 0.26;
        yawZ = Math.sin(u * Math.PI) * 0.14;
      } else {
        pitchX = flipSign * u * Math.PI * 2;
        rollY = Math.sin(u * Math.PI) * 0.28;
        yawZ = Math.sin(u * Math.PI) * 0.16;
      }

      return {
        T_AIR, T_BOUNCE, T_SHATTER, T_ACTIVE,
        phase: 'air',
        gx, gy, gz,
        pitchX, rollY, yawZ,
        flash: Math.max(0, 1 - t / 0.22),
        blastP: t < 0.48 ? clamp01(t / 0.48) : -1,
        landP: -1,
        shatterT: -1,
        shake: t < 0.16 ? (1 - t / 0.16) * 4.5 : 0,
        cardVisible: true
      };
    }

    if (isShatter) {
      const shatterT = t - T_AIR;
      const u = clamp01(shatterT / T_SHATTER);
      return {
        T_AIR, T_BOUNCE, T_SHATTER, T_ACTIVE,
        phase: u < 1 ? 'shatter' : 'settled',
        gx: cfg.baseX, gy: cfg.baseY, gz: cfg.baseZ,
        pitchX: 0, rollY: 0, yawZ: 0,
        flash: 0,
        blastP: -1,
        landP: shatterT < 0.38 ? clamp01(shatterT / 0.38) : -1,
        shatterT,
        shake: u < 0.25 ? (1 - u / 0.25) * 4.8 : 0,
        cardVisible: false
      };
    }

    const tb = t - T_AIR;
    const u = clamp01(tb / T_BOUNCE);
    const settleFactor = Math.sin(0.85 * Math.PI) * (1 - easeOutCubic(u));
    return {
      T_AIR, T_BOUNCE, T_SHATTER, T_ACTIVE,
      phase: u < 1 ? 'bounce' : 'settled',
      gx: cfg.baseX + knockX * settleFactor,
      gy: cfg.baseY + knockY * settleFactor,
      gz: cfg.baseZ + bounceH * 4 * u * (1 - u),
      pitchX: flipSign * Math.sin(u * Math.PI * 2) * 0.12 * (1 - u),
      rollY: Math.sin(u * Math.PI) * 0.08 * (1 - u),
      yawZ: 0,
      flash: 0,
      blastP: -1,
      landP: tb < 0.36 ? clamp01(tb / 0.36) : -1,
      shatterT: -1,
      shake: u < 0.35 ? (1 - u / 0.35) * 2.4 : 0,
      cardVisible: true
    };
  }

  let activeCam = null;

  function createOrbitCamera(canvas, opts) {
    const params = parseParams();
    // Default steeper top-down pitch (+0.14 rad ≈ +8° more top-down across all 3D previews)
    const pitchBoost = 0.14;
    const cfg = Object.assign({
      yaw: -0.26, pitch: 0.72, dist: 6.8,
      minPitch: 0.18, maxPitch: 1.48,
      minDist: 3.6, maxDist: 13.5,
      targetX: 0, targetY: 0, targetZ: 0.16,
      fovScale: 1.48, centerY: 0.54,
      disableOrbit: false,
      onClick: null,
      onHover: null,
      presets: null
    }, opts || {});

    const baseYaw = cfg.yaw;
    const basePitch = clamp(cfg.pitch + pitchBoost, cfg.minPitch, cfg.maxPitch);
    const initDYaw = (parseFloat(params.dyaw) || 0) * Math.PI / 180;
    const initDPitch = (parseFloat(params.dpitch) || 0) * Math.PI / 180;

    const state = {
      baseYaw,
      basePitch,
      yaw: baseYaw + initDYaw,
      pitch: clamp(basePitch + initDPitch, cfg.minPitch, cfg.maxPitch),
      dist: cfg.dist,
      pos: { x: 0, y: -5, z: 5 },
      R: { x: 1, y: 0, z: 0 },
      U: { x: 0, y: 0, z: 1 },
      F: { x: 0, y: 1, z: 0 },
      shakeX: 0,
      shakeY: 0,
      dragging: false,
      moved: false,
      dragX: 0,
      dragY: 0,
      startYaw: 0,
      startPitch: 0
    };

    const presets = cfg.presets || {
      default: { yaw: baseYaw, pitch: basePitch, dist: cfg.dist },
      low:     { yaw: 0.54, pitch: 0.34, dist: Math.max(cfg.minDist, cfg.dist * 0.86) },
      top:     { yaw: 0.0, pitch: 1.38, dist: Math.min(cfg.maxDist, cfg.dist * 1.04) }
    };

    function reportAngle() {
      if (window.parent && window.parent !== window) {
        try {
          window.parent.postMessage({
            type: 'passwatch-cam-report',
            yawDeg: Math.round(((state.yaw * 180 / Math.PI) % 360 + 360) % 360),
            pitchDeg: Math.round(state.pitch * 180 / Math.PI),
            dYawDeg: Math.round((state.yaw - baseYaw) * 180 / Math.PI),
            dPitchDeg: Math.round((state.pitch - basePitch) * 180 / Math.PI)
          }, '*');
        } catch (_) {}
      }
    }

    function update() {
      const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
      const cy = Math.cos(state.yaw),   sy = Math.sin(state.yaw);
      state.pos = {
        x: cfg.targetX + state.dist * cp * sy,
        y: cfg.targetY - state.dist * cp * cy,
        z: cfg.targetZ + state.dist * sp
      };
      let fx = cfg.targetX - state.pos.x;
      let fy = cfg.targetY - state.pos.y;
      let fz = cfg.targetZ - state.pos.z;
      const fl = Math.hypot(fx, fy, fz) || 1;
      state.F = { x: fx / fl, y: fy / fl, z: fz / fl };
      let rx = state.F.y, ry = -state.F.x;
      const rl = Math.hypot(rx, ry) || 1;
      state.R = { x: rx / rl, y: ry / rl, z: 0 };
      state.U = {
        x: state.R.y * state.F.z - state.R.z * state.F.y,
        y: state.R.z * state.F.x - state.R.x * state.F.z,
        z: state.R.x * state.F.y - state.R.y * state.F.x
      };
    }

    function project(x, y, z) {
      const W = canvas.width, H = canvas.height;
      const dx = x - state.pos.x, dy = y - state.pos.y, dz = z - state.pos.z;
      const vx = dx * state.R.x + dy * state.R.y + dz * state.R.z;
      const vy = dx * state.U.x + dy * state.U.y + dz * state.U.z;
      const vz = dx * state.F.x + dy * state.F.y + dz * state.F.z;
      const safeZ = Math.max(0.35, vz);
      const s = (H * cfg.fovScale) / safeZ;
      return {
        x: W * 0.5 + vx * s + state.shakeX,
        y: H * cfg.centerY - vy * s + state.shakeY,
        vz,
        depth: vz,
        s
      };
    }

    function setPreset(name) {
      const p = presets[name];
      if (!p) return;
      state.yaw = p.yaw;
      state.pitch = p.pitch;
      state.dist = p.dist;
      update();
      reportAngle();
    }

    function setOffsetDeg(dYawDeg, dPitchDeg) {
      if (cfg.disableOrbit) return;
      if (typeof dYawDeg === 'number') state.yaw = baseYaw + dYawDeg * Math.PI / 180;
      if (typeof dPitchDeg === 'number') state.pitch = clamp(basePitch + dPitchDeg * Math.PI / 180, cfg.minPitch, cfg.maxPitch);
      update();
      reportAngle();
    }

    function nudgeDeg(dYawDeg, dPitchDeg, dDist) {
      if (cfg.disableOrbit) return;
      if (typeof dYawDeg === 'number') state.yaw += dYawDeg * Math.PI / 180;
      if (typeof dPitchDeg === 'number') state.pitch = clamp(state.pitch + dPitchDeg * Math.PI / 180, cfg.minPitch, cfg.maxPitch);
      if (typeof dDist === 'number') state.dist = clamp(state.dist + dDist, cfg.minDist, cfg.maxDist);
      update();
      reportAngle();
    }

    function hudText(timeScale, gravity) {
      if (cfg.disableOrbit) {
        return `2D 手牌视角 · 速率 ${timeScale}× · 单击重播`;
      }
      const degY = Math.round(((state.yaw * 180 / Math.PI) % 360 + 360) % 360);
      const degP = Math.round(state.pitch * 180 / Math.PI);
      return `3D 视角 偏航 ${degY}° · 俯仰 ${degP}° · 距离 ${state.dist.toFixed(1)} | 速率 ${timeScale}× · g=${gravity} | 拖拽/A D 旋转 · W S 俯仰 · 滚轮缩放`;
    }

    canvas.addEventListener('pointerdown', (e) => {
      state.dragging = true;
      state.moved = false;
      state.dragX = e.clientX;
      state.dragY = e.clientY;
      state.startYaw = state.yaw;
      state.startPitch = state.pitch;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });

    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;
      if (state.dragging && !cfg.disableOrbit) {
        const dx = e.clientX - state.dragX;
        const dy = e.clientY - state.dragY;
        if (Math.hypot(dx, dy) > 4) state.moved = true;
        if (state.moved) {
          state.yaw = state.startYaw - dx * 0.0085;
          state.pitch = clamp(state.startPitch + dy * 0.0075, cfg.minPitch, cfg.maxPitch);
          reportAngle();
        }
      } else if (cfg.onHover) {
        cfg.onHover(sx, sy);
      }
    });

    canvas.addEventListener('pointerup', (e) => {
      if (!state.moved && cfg.onClick) {
        const rect = canvas.getBoundingClientRect();
        const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
        const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;
        cfg.onClick(sx, sy);
      }
      state.dragging = false;
    });

    canvas.addEventListener('wheel', (e) => {
      if (cfg.disableOrbit) return;
      e.preventDefault();
      state.dist = clamp(state.dist + e.deltaY * 0.0055, cfg.minDist, cfg.maxDist);
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (cfg.disableOrbit) return;
      const k = e.key.toLowerCase();
      if (k === 'a') nudgeDeg(-12, 0, 0);
      else if (k === 'd') nudgeDeg(12, 0, 0);
      else if (k === 'w') nudgeDeg(0, 6, 0);
      else if (k === 's') nudgeDeg(0, -6, 0);
      else if (k === 'q') nudgeDeg(0, 0, -0.45);
      else if (k === 'e') nudgeDeg(0, 0, 0.45);
    });

    update();
    reportAngle();
    const api = { state, update, project, setPreset, setOffsetDeg, nudgeDeg, hudText, presets };
    activeCam = api;
    return api;
  }

  function createHostBridge(handlers) {
    const params = parseParams();
    const isEmbed = params.embed === '1';
    injectBaseStyles(isEmbed);

    const state = {
      isEmbed,
      params,
      timeScale: params.speed ? parseFloat(params.speed) : 0.75,
      gravity: params.g ? parseFloat(params.g) : 24,
      autoLoop: params.loop !== '0'
    };

    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'passwatch-tune') {
        if (typeof d.timeScale === 'number') state.timeScale = d.timeScale;
        if (typeof d.gravity === 'number') state.gravity = d.gravity;
        if (typeof d.autoLoop === 'boolean') state.autoLoop = d.autoLoop;
        if (handlers.onTune) handlers.onTune(state);
      } else if (d.type === 'passwatch-cam-offset') {
        if (activeCam) activeCam.setOffsetDeg(d.dYawDeg, d.dPitchDeg);
      } else if (d.type === 'passwatch-cmd') {
        if (d.cmd === 'replay' && handlers.onReplay) handlers.onReplay();
        if (d.cmd === 'cam' && handlers.onCam) handlers.onCam(d.preset);
        if (d.cmd === 'nudge' && activeCam) activeCam.nudgeDeg(d.dYaw || 0, d.dPitch || 0, d.dDist || 0);
      }
    });

    return state;
  }

  window.PasswatchStage = {
    clamp,
    parseParams,
    injectBaseStyles,
    evalUpwardLaunch,
    createOrbitCamera,
    createHostBridge
  };
})();
