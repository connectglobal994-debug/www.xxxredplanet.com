'use client';

import { useEffect, useRef } from 'react';

export function MarsBroadcastCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let angle = 0;
    let animationFrame = 0;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, bounds.width);
      height = Math.max(1, bounds.height);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    };

    const draw = () => {
      context.clearRect(0, 0, width, height);
      context.fillStyle = '#09090e';
      context.fillRect(0, 0, width, height);

      // Deterministic star field: decorative only, with no simulated telemetry.
      for (let i = 0; i < 105; i += 1) {
        const x = (i * 127.7 + (i % 7) * 19) % width;
        const y = (i * 61.3 + (i % 11) * 13) % height;
        const alpha = 0.18 + ((i * 17) % 6) * 0.08;
        context.fillStyle = `rgba(225, 229, 239, ${alpha})`;
        context.fillRect(x, y, i % 9 === 0 ? 2 : 1, i % 9 === 0 ? 2 : 1);
      }

      const centerX = width * 0.29;
      const centerY = height * 0.58;
      const radius = Math.min(height * 0.72, width * 0.22);

      const halo = context.createRadialGradient(centerX, centerY, radius * 0.65, centerX, centerY, radius * 1.65);
      halo.addColorStop(0, 'rgba(238, 73, 39, 0.25)');
      halo.addColorStop(0.65, 'rgba(161, 27, 26, 0.10)');
      halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
      context.fillStyle = halo;
      context.fillRect(centerX - radius * 1.7, centerY - radius * 1.7, radius * 3.4, radius * 3.4);

      // Procedural Mars illustration inspired by the original Mars3DHero.
      context.save();
      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.clip();

      const planetGradient = context.createRadialGradient(
        centerX - radius * 0.34,
        centerY - radius * 0.34,
        radius * 0.06,
        centerX + radius * 0.12,
        centerY + radius * 0.10,
        radius * 1.2,
      );
      planetGradient.addColorStop(0, '#ff9a70');
      planetGradient.addColorStop(0.34, '#db5439');
      planetGradient.addColorStop(0.72, '#8e281f');
      planetGradient.addColorStop(1, '#260d12');
      context.fillStyle = planetGradient;
      context.fillRect(centerX - radius, centerY - radius, radius * 2, radius * 2);

      context.globalAlpha = 0.22;
      context.fillStyle = '#351016';
      for (let i = 0; i < 14; i += 1) {
        const craterAngle = angle * 0.18 + i * 2.399;
        const orbit = radius * (0.18 + (i % 4) * 0.13);
        const craterX = centerX + Math.cos(craterAngle) * orbit;
        const craterY = centerY + Math.sin(craterAngle) * orbit * 0.76;
        const craterRadius = radius * (0.035 + (i % 3) * 0.018);
        context.beginPath();
        context.ellipse(craterX, craterY, craterRadius, craterRadius * 0.72, craterAngle, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;

      const shadow = context.createLinearGradient(centerX - radius, centerY, centerX + radius, centerY);
      shadow.addColorStop(0, 'rgba(0, 0, 0, 0)');
      shadow.addColorStop(0.62, 'rgba(0, 0, 0, 0.08)');
      shadow.addColorStop(1, 'rgba(0, 0, 0, 0.76)');
      context.fillStyle = shadow;
      context.fillRect(centerX - radius, centerY - radius, radius * 2, radius * 2);
      context.restore();

      // Orbital relay ring and its single decorative marker.
      context.save();
      context.translate(centerX, centerY);
      context.rotate(-0.28);
      context.strokeStyle = 'rgba(228, 88, 75, 0.54)';
      context.lineWidth = 2;
      context.beginPath();
      context.ellipse(0, 0, radius * 1.43, radius * 0.43, 0, 0, Math.PI * 2);
      context.stroke();
      context.strokeStyle = 'rgba(235, 170, 132, 0.36)';
      context.lineWidth = 1;
      context.beginPath();
      context.ellipse(0, 0, radius * 1.55, radius * 0.49, 0, 0, Math.PI * 2);
      context.stroke();
      const markerAngle = angle * 0.42;
      context.fillStyle = '#ffc3ad';
      context.shadowColor = '#ff4b35';
      context.shadowBlur = 12;
      context.beginPath();
      context.arc(Math.cos(markerAngle) * radius * 1.43, Math.sin(markerAngle) * radius * 0.43, 3.2, 0, Math.PI * 2);
      context.fill();
      context.restore();

      angle += 0.0035;
      if (!motion.matches) animationFrame = window.requestAnimationFrame(draw);
    };

    const redraw = () => {
      window.cancelAnimationFrame(animationFrame);
      resize();
      draw();
    };
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    motion.addEventListener('change', redraw);
    redraw();

    return () => {
      observer.disconnect();
      motion.removeEventListener('change', redraw);
      window.cancelAnimationFrame(animationFrame);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />;
}

export default function RNNBroadcastHeader() {
  return (
    <header id="rnn-home" className="flex flex-wrap items-center justify-between gap-5 border-b border-white/15 pb-5">
      <h1 className="flex items-center gap-4">
        <span className="border-l-4 border-[#ff5934] pl-3 text-4xl font-black italic tracking-tighter">RNN</span>
        <span className="text-xs font-semibold uppercase tracking-widest text-neutral-200">Red Planet<br />News Network</span>
      </h1>
      <nav aria-label="Red Planet News Network" className="flex flex-wrap gap-x-5 gap-y-3 text-sm text-neutral-300">
        <a className="hover:text-[#ff957a]" href="#channels">Channels</a>
        <a className="hover:text-[#ff957a]" href="#schedule">Schedule</a>
        <a className="hover:text-[#ff957a]" href="#news">News</a>
        <a className="hover:text-[#ff957a]" href="#music-assistant">Music</a>
        <a className="hover:text-[#ff957a]" href="#about">About</a>
      </nav>
    </header>
  );
}
