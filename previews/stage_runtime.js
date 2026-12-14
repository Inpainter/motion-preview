(function () {
  // Common styling for all Passwatch 4:3 standalone & embedded previews
  const STYLE = `
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%;
      background: #14191f; color: #eef2f6;
      font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
      overflow: hidden;
    }
    .pw-wrap {
      width: 100%; height: 100%;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 6px; gap: 6px;
    }
    body.pw-embed .pw-wrap { padding: 0; gap: 0; }
    .pw-bar {
      width: 100%; max-width: 960px;
      display: flex; align-items: center; justify-content: space-between;
      gap: 6px; flex-wrap: wrap;
      background: #1a212a; border: 1px solid #2d3845; border-radius: 7px;
      padding: 5px 8px; font-size: 12px;
    }
    body.pw-embed .pw-bar { display: none; }
    .pw-grp { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
    .pw-bar button {
      background: #232d39; color: #d5dfe9; border: 1px solid #354454;
      border-radius: 5px; padding: 3px 8px; font-size: 12px; cursor: pointer;
    }
    .pw-bar button:hover { border-color: #d4a64a; color: #fff; }
    .pw-bar button.active { background: #d4a64a; color: #12161c; border-color: #f4d88c; font-weight: 700; }
    .pw-bar button.on { background: #2c3846; color: #f6e3ac; border-color: #d4a64a; }
    .pw-stage {
      position: relative; width: 100%; height: 100%;
      aspect-ratio: 4 / 3;
      max-width: 100%; max-height: 100%;
      background: #182028; border-radius: 8px; overflow: hidden;
      border: 1px solid #2c3844;
    }
    body.pw-embed .pw-stage { border: 0; border-radius: 0; }
    canvas.pixel-canvas {
      width: 100%; height: 100%; display: block;
      image-rendering: pixelated; image-rendering: crisp-edges;
      cursor: grab; touch-action: none;
    }
    canvas.pixel-canvas:active { cursor: grabbing; }
    .pw-hud {
      position: absolute; pointer-events: none;
      background: rgba(14, 19, 25, 0.72); border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 5px; padding: 3px 8px; font-size: 11px; color: #d7e1eb;
    }
    .pw-hud-tl { top: 8px; left: 8px; max-width: 66%; }
    .pw-hud-tr { top: 8px; right: 8px; font-family: monospace; color: #f5df9e; }
    .pw-hud-bl { bottom: 8px; left: 8px; font-family: monospace; font-size: 10.5px; color: #9fb0c2; }
  `;

  const styleEl = document.createElement('style');
  styleEl.textContent = STYLE;
  document.head.appendChild(styleEl);

  function parseHashParams() {
    const raw = (location.hash || '').replace(/^#/, '');
    const out = {};
    if (!raw) return out;
    for (const part of raw.split('&')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        out[decodeURIComponent(part.slice(0, idx))] = decodeURIComponent(part.slice(idx + 1));
      }
    }
    return out;
  }

  function createHostBridge(hooks = {}) {
    const params = parseHashParams();
    const state = {
      params,
      embed: params.embed === '1',
      timeScale: params.speed ? parseFloat(params.speed) : 0.75,
      gravity: params.g ? parseFloat(params.g) : 24.0,
      autoLoop: params.loop ? params.loop !== '0' : true,
      dYawDeg: params.dyaw ? parseFloat(params.dyaw) : 0,
      dPitchDeg: params.dpitch ? parseFloat(params.dpitch) : 0,
    };
    if (state.embed) {
      document.addEventListener('DOMContentLoaded', () => document.body.classList.add('pw-embed'));
      if (document.body) document.body.classList.add('pw-embed');
    }

    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'passwatch-tune') {
        if (typeof d.timeScale === 'number') state.timeScale = d.timeScale;
        if (typeof d.gravity === 'number') state.gravity = d.gravity;
        if (typeof d.autoLoop === 'boolean') state.autoLoop = d.autoLoop;
        if (hooks.onTune) hooks.onTune(state);
      } else if (d.type === 'passwatch-cam-offset') {
        if (typeof d.dYawDeg === 'number') state.dYawDeg = d.dYawDeg;
        if (typeof d.dPitchDeg === 'number') state.dPitchDeg = d.dPitchDeg;
        if (state.onCamOffset) state.onCamOffset(state.dYawDeg, state.dPitchDeg);
        if (hooks.onCamOffset) hooks.onCamOffset(state.dYawDeg, state.dPitchDeg);
      } else if (d.type === 'passwatch-cmd') {
        if (d.cmd === 'replay' && hooks.onReplay) hooks.onReplay();
        if (d.cmd === 'cam' && hooks.onCam) hooks.onCam(d.preset);
      }
    });

    return state;
  }

  function createOrbitCamera(canvas, opts = {}) {
    // Default pitch raised by +0.14 rad (~ +8 deg higher top-down view) across all stages
    const baseYaw = opts.yaw ?? -0.34;
    const basePitch = Math.min(1.36, (opts.pitch ?? 0.56) + 0.14);
    const baseDist = opts.dist ?? 6.5;
    const baseTargetZ = opts.targetZ ?? 0.22;
    const fovScale = opts.fovScale ?? 1.42;
    const centerYRatio = opts.centerY ?? 0.55;

    const state = {
      yaw: baseYaw,
      pitch: basePitch,
      dist: baseDist,
      targetZ: baseTargetZ,
      dYaw: 0,
      dPitch: 0,
      pos: { x: 0, y: 0, z: 0 },
      fwd: { x: 0, y: 0, z: 0 },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: 0, z: 1 },
      shakeX: 0,
      shakeY: 0,
    };

    function reportOffset() {
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({
            type: 'passwatch-cam-report',
            dYawDeg: Math.round((state.dYaw * 180) / Math.PI),
            dPitchDeg: Math.round((state.dPitch * 180) / Math.PI)
          }, '*');
        }
      } catch (_) {}
    }

    function setOffsetDeg(dYawDeg, dPitchDeg) {
      state.dYaw = (dYawDeg * Math.PI) / 180;
      state.dPitch = (dPitchDeg * Math.PI) / 180;
    }

    function update() {
      const effYaw = state.yaw + state.dYaw;
      const effPitch = Math.max(0.14, Math.min(1.44, state.pitch + state.dPitch));
      const cp = Math.cos(effPitch), sp = Math.sin(effPitch);
      const sy = Math.sin(effYaw), cy = Math.cos(effYaw);
      state.pos = {
        x: state.dist * cp * sy,
        y: -state.dist * cp * cy,
        z: state.targetZ + state.dist * sp
      };
      const fx = -state.pos.x, fy = -state.pos.y, fz = state.targetZ - state.pos.z;
      const fl = Math.hypot(fx, fy, fz) || 1;
      state.fwd = { x: fx / fl, y: fy / fl, z: fz / fl };
      const rx = state.fwd.y, ry = -state.fwd.x;
      const rl = Math.hypot(rx, ry) || 1;
      state.right = { x: rx / rl, y: ry / rl, z: 0 };
      state.up = {
        x: state.right.y * state.fwd.z - state.right.z * state.fwd.y,
        y: state.right.z * state.fwd.x - state.right.x * state.fwd.z,
        z: state.right.x * state.fwd.y - state.right.y * state.fwd.x
      };
    }

    function project(x, y, z) {
      const W = canvas.width, H = canvas.height;
      const dx = x - state.pos.x, dy = y - state.pos.y, dz = z - state.pos.z;
      const vx = dx * state.right.x + dy * state.right.y + dz * state.right.z;
      const vy = dx * state.up.x + dy * state.up.y + dz * state.up.z;
      const vz = Math.max(0.35, dx * state.fwd.x + dy * state.fwd.y + dz * state.fwd.z);
      const fov = Math.min(W, H) * fovScale;
      const s = fov / vz;
      return {
        x: W * 0.5 + vx * s + state.shakeX,
        y: H * centerYRatio - vy * s + state.shakeY,
        s,
        vz
      };
    }

    function setPreset(name) {
      state.dYaw = 0;
      state.dPitch = 0;
      if (name === 'low') {
        state.yaw = -0.52; state.pitch = 0.34; state.dist = 6.3;
      } else if (name === 'top') {
        state.yaw = 0.0; state.pitch = 1.24; state.dist = 6.6;
      } else {
        state.yaw = baseYaw; state.pitch = basePitch; state.dist = baseDist;
      }
      reportOffset();
    }

    let dragging = false, moved = false, lastX = 0, lastY = 0;
    canvas.addEventListener('pointerdown', (e) => {
      dragging = true; moved = false; lastX = e.clientX; lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      state.dYaw += dx * 0.008;
      state.dPitch = Math.max(-0.65, Math.min(0.75, state.dPitch + dy * 0.007));
      lastX = e.clientX; lastY = e.clientY;
      reportOffset();
    });
    canvas.addEventListener('pointerup', (e) => {
      if (dragging && !moved && opts.onClick) opts.onClick(e);
      dragging = false;
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      state.dist = Math.max(4.2, Math.min(10.5, state.dist + e.deltaY * 0.004));
    }, { passive: false });

    update();
    return { state, update, project, setPreset, setOffsetDeg };
  }

  // Reusable Upward Launch + True Double-Sided 360-deg Flip + Micro-Bounce Physics Module
  // Strictly in-place (zero horizontal knockX / knockY translation; pure vertical launch + 360-deg flip)
  function evalUpwardLaunch(dt, cfg = {}) {
    const g = cfg.g ?? 24.0;
    const baseX = cfg.baseX ?? 0;
    const baseY = cfg.baseY ?? 0;
    const baseZ = cfg.baseZ ?? 0.14;
    const peakZ = cfg.peakZ ?? 1.92;
    const flipSign = cfg.flipSign ?? -1;
    const mode = cfg.mode ?? 'eruption';

    const H1 = Math.max(0.3, peakZ - baseZ);
    const vz1 = Math.sqrt(2 * g * H1);
    const T_UP = vz1 / g;
    const T_AIR = 2 * T_UP;
    const H2 = H1 * 0.11;
    const vz2 = Math.sqrt(2 * g * H2);
    const T_BOUNCE = (2 * vz2) / g;
    const T_ACTIVE = T_AIR + T_BOUNCE;

    const out = {
      gx: baseX,
      gy: baseY,
      gz: baseZ,
      pitchX: 0,
      rollY: 0,
      yawZ: 0,
      flash: 0,
      shake: 0,
      landP: -1,
      T_AIR,
      T_ACTIVE,
      inAir: false
    };

    if (dt < 0) return out;

    if (dt < T_AIR) {
      out.inAir = true;
      const u = dt / T_AIR;
      out.gz = Math.max(baseZ, baseZ + vz1 * dt - 0.5 * g * dt * dt);
      const spinU = u < 0.10 ? 0.5 * (u / 0.10) * (u / 0.10) * 0.10 : (u > 0.90 ? 1 - 0.5 * Math.pow((1 - u) / 0.10, 2) * 0.10 : u);
      out.pitchX = flipSign * spinU * Math.PI * 2;
      out.rollY = Math.sin(u * Math.PI) * (mode === 'shockwave' ? 0.24 : 0.12);
      out.yawZ = Math.sin(u * Math.PI) * (mode === 'shockwave' ? -0.14 : 0.06);
      out.flash = dt < 0.14 ? (1 - dt / 0.14) * 0.90 : 0;
      if (dt < 0.16) out.shake = (1 - dt / 0.16) * 5.8;
    } else if (dt < T_ACTIVE) {
      const bt = dt - T_AIR;
      const bu = bt / T_BOUNCE;
      out.gz = Math.max(baseZ, baseZ + vz2 * bt - 0.5 * g * bt * bt);
      out.pitchX = flipSign * Math.PI * 2 - flipSign * Math.sin(bu * Math.PI) * 0.14;
      out.rollY = Math.sin(bu * Math.PI) * 0.05;
      out.landP = Math.min(1, bt / 0.34);
      if (bt < 0.12) out.shake = (1 - bt / 0.12) * 3.0;
    } else if (dt < T_ACTIVE + 0.34) {
      out.landP = Math.min(1, (dt - T_ACTIVE + T_BOUNCE) / 0.34);
    }

    return out;
  }

  window.PasswatchStage = {
    createHostBridge,
    createOrbitCamera,
    parseHashParams,
    evalUpwardLaunch
  };
})();
