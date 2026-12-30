/**
 * Simulation Engine & Animation Controller for Problem 12:
 * I/O Management and Data Transfer (Polling, Interrupt-Driven I/O, DMA)
 */
(function () {
  'use strict';

  const PRESETS = {
    disk: {
      transferSizeKB: 64,
      chunkSizeB: 4096,
      deviceSpeedMBs: 10,
      busBandwidthMBs: 100,
      pollIntervalUs: 150,
      interruptOverheadUs: 50,
      dmaSetupUs: 25
    },
    sensor: {
      transferSizeKB: 8,
      chunkSizeB: 512,
      deviceSpeedMBs: 1,
      busBandwidthMBs: 50,
      pollIntervalUs: 200,
      interruptOverheadUs: 40,
      dmaSetupUs: 20
    },
    nvme: {
      transferSizeKB: 256,
      chunkSizeB: 4096,
      deviceSpeedMBs: 80,
      busBandwidthMBs: 200,
      pollIntervalUs: 100,
      interruptOverheadUs: 60,
      dmaSetupUs: 30
    },
    highint: {
      transferSizeKB: 64,
      chunkSizeB: 1024,
      deviceSpeedMBs: 20,
      busBandwidthMBs: 100,
      pollIntervalUs: 80,
      interruptOverheadUs: 120,
      dmaSetupUs: 25
    }
  };

  const COLORS = {
    user: '#cbd5e1',     // CPU Free / User Task
    init: '#6366f1',     // Init / DMA Setup
    poll: '#f59e0b',     // Polling / Busy-Wait
    isr: '#ef4444',      // Interrupt Overhead
    copy: '#0ea5e9',     // CPU Data Copy
    dma: '#10b981',      // DMA Data Transfer
    idle: '#e2e8f0',     // Bus Idle
    check: '#fbbf24'     // Status Check on Bus
  };

  const state = {
    mode: 'polling', // polling | interrupt | dma | compare
    playing: false,
    speed: 1,
    currentTimeUs: 0,
    rafId: null,
    lastFrameTs: null,
    results: null
  };

  function getParams() {
    return {
      transferSizeKB: Number(document.getElementById('paramTransferKB').value),
      chunkSizeB: Number(document.getElementById('paramChunkB').value),
      deviceSpeedMBs: Number(document.getElementById('paramDeviceMBs').value),
      busBandwidthMBs: Number(document.getElementById('paramBusMBs').value),
      pollIntervalUs: Number(document.getElementById('paramPollUs').value),
      interruptOverheadUs: Number(document.getElementById('paramIntUs').value),
      dmaSetupUs: Number(document.getElementById('paramDmaUs').value)
    };
  }

  function syncParamLabels(p) {
    document.getElementById('valTransferKB').textContent = `${p.transferSizeKB} KB`;
    document.getElementById('valDeviceMBs').textContent = `${p.deviceSpeedMBs} MB/s`;
    document.getElementById('valBusMBs').textContent = `${p.busBandwidthMBs} MB/s`;
    document.getElementById('valPollUs').textContent = `${p.pollIntervalUs} µs`;
    document.getElementById('valIntUs').textContent = `${p.interruptOverheadUs} µs`;
    document.getElementById('valDmaUs').textContent = `${p.dmaSetupUs} µs`;
  }

  /**
   * Build deterministic CPU & Bus timelines under identical timing assumptions.
   * Units: time in microseconds (us), 1 KB = 1024 B, 1 MB/s = 1024 KB/s = 1.024 B/us.
   */
  function simulateMechanism(mech, p) {
    const totalBytes = p.transferSizeKB * 1024;
    const chunks = Math.max(1, Math.ceil(totalBytes / p.chunkSizeB));
    const devRateBPerUs = p.deviceSpeedMBs * 1.048576; // 1 MB/s = 1024*1024 B/s = 1.048576 B/us
    const busRateBPerUs = p.busBandwidthMBs * 1.048576;

    const tDev = p.chunkSizeB / devRateBPerUs;
    const tBus = p.chunkSizeB / busRateBPerUs;
    const tInit = 10; // 10 us initial command
    const tCheck = Math.min(2, p.pollIntervalUs * 0.15);

    const cpuSegs = [];
    const busSegs = [];
    const events = [];

    let t = 0;
    let cpuBusyUs = 0;
    let interrupts = 0;
    let polls = 0;

    if (mech === 'polling') {
      cpuSegs.push({ start: t, end: t + tInit, type: 'init', label: 'CPU Issue I/O Cmd' });
      busSegs.push({ start: t, end: t + tInit, type: 'init', label: 'Cmd on Bus' });
      events.push({ start: t, end: t + tInit, cpuState: 'INIT I/O', devState: 'IDLE', busOwner: 'CPU', dmaState: 'IDLE', chunk: 0, msg: 'CPU issues I/O read command to Device Controller.' });
      t += tInit;
      cpuBusyUs += tInit;

      for (let c = 1; c <= chunks; c++) {
        const pollCount = Math.max(1, Math.ceil(tDev / p.pollIntervalUs));
        const waitTotal = pollCount * p.pollIntervalUs;
        polls += pollCount;

        // Device preparing + CPU polling
        for (let k = 0; k < pollCount; k++) {
          const pStart = t + k * p.pollIntervalUs;
          const pEnd = pStart + p.pollIntervalUs;
          const devReady = (k + 1) * p.pollIntervalUs >= tDev;
          cpuSegs.push({ start: pStart, end: pEnd, type: 'poll', label: 'CPU Polling' });
          busSegs.push({ start: pStart, end: pStart + tCheck, type: 'check', label: 'Status Read' });
          if (pEnd > pStart + tCheck) {
            busSegs.push({ start: pStart + tCheck, end: pEnd, type: 'idle', label: 'Bus Idle' });
          }
          events.push({
            start: pStart,
            end: pEnd,
            cpuState: 'POLLING',
            devState: devReady ? 'READY' : 'BUSY',
            busOwner: 'CPU (Poll)',
            dmaState: 'IDLE',
            chunk: c - 1,
            msg: `Chunk ${c}/${chunks}: CPU polls Status Register (poll #${k + 1}) — Device is ${devReady ? 'READY' : 'BUSY'}.`
          });
        }
        t += waitTotal;
        cpuBusyUs += waitTotal;

        // CPU transfers chunk over bus
        cpuSegs.push({ start: t, end: t + tBus, type: 'copy', label: 'CPU Data Copy' });
        busSegs.push({ start: t, end: t + tBus, type: 'copy', label: 'CPU Data Transfer' });
        events.push({
          start: t,
          end: t + tBus,
          cpuState: 'DATA COPY',
          devState: 'READY',
          busOwner: 'CPU -> RAM',
          dmaState: 'IDLE',
          chunk: c,
          msg: `Chunk ${c}/${chunks}: CPU copies ${p.chunkSizeB} B from Controller to Main Memory.`
        });
        t += tBus;
        cpuBusyUs += tBus;
      }
    } else if (mech === 'interrupt') {
      cpuSegs.push({ start: t, end: t + tInit, type: 'init', label: 'CPU Issue I/O Cmd' });
      busSegs.push({ start: t, end: t + tInit, type: 'init', label: 'Cmd on Bus' });
      events.push({ start: t, end: t + tInit, cpuState: 'INIT I/O', devState: 'IDLE', busOwner: 'CPU', dmaState: 'IDLE', chunk: 0, msg: 'CPU issues I/O command and switches to user tasks.' });
      t += tInit;
      cpuBusyUs += tInit;

      for (let c = 1; c <= chunks; c++) {
        // Device prepares while CPU is free
        cpuSegs.push({ start: t, end: t + tDev, type: 'user', label: 'CPU Free (User Task)' });
        busSegs.push({ start: t, end: t + tDev, type: 'idle', label: 'Bus Idle' });
        events.push({
          start: t,
          end: t + tDev,
          cpuState: 'USER TASK (FREE)',
          devState: 'BUSY',
          busOwner: 'FREE',
          dmaState: 'IDLE',
          chunk: c - 1,
          msg: `Chunk ${c}/${chunks}: Device preparing data; CPU executes other user programs.`
        });
        t += tDev;

        // Interrupt overhead
        interrupts++;
        cpuSegs.push({ start: t, end: t + p.interruptOverheadUs, type: 'isr', label: 'ISR Overhead' });
        busSegs.push({ start: t, end: t + p.interruptOverheadUs, type: 'idle', label: 'Bus Idle (ISR)' });
        events.push({
          start: t,
          end: t + p.interruptOverheadUs,
          cpuState: 'ISR OVERHEAD',
          devState: 'READY (IRQ!)',
          busOwner: 'FREE',
          dmaState: 'IDLE',
          chunk: c - 1,
          msg: `Chunk ${c}/${chunks}: Device raises IRQ! CPU saves context & runs ISR (${p.interruptOverheadUs} µs).`
        });
        t += p.interruptOverheadUs;
        cpuBusyUs += p.interruptOverheadUs;

        // CPU transfers chunk
        cpuSegs.push({ start: t, end: t + tBus, type: 'copy', label: 'CPU Data Copy' });
        busSegs.push({ start: t, end: t + tBus, type: 'copy', label: 'CPU Data Transfer' });
        events.push({
          start: t,
          end: t + tBus,
          cpuState: 'DATA COPY',
          devState: 'READY',
          busOwner: 'CPU -> RAM',
          dmaState: 'IDLE',
          chunk: c,
          msg: `Chunk ${c}/${chunks}: CPU transfers ${p.chunkSizeB} B to Main Memory.`
        });
        t += tBus;
        cpuBusyUs += tBus;
      }
    } else if (mech === 'dma') {
      // CPU programs DMA controller
      cpuSegs.push({ start: t, end: t + p.dmaSetupUs, type: 'init', label: 'DMA Setup' });
      busSegs.push({ start: t, end: t + p.dmaSetupUs, type: 'init', label: 'DMAC Config' });
      events.push({
        start: t,
        end: t + p.dmaSetupUs,
        cpuState: 'DMA SETUP',
        devState: 'IDLE',
        busOwner: 'CPU',
        dmaState: 'CONFIGURING',
        chunk: 0,
        msg: `CPU programs DMA Controller (address, ${p.transferSizeKB} KB count) in ${p.dmaSetupUs} µs, then returns to user tasks.`
      });
      t += p.dmaSetupUs;
      cpuBusyUs += p.dmaSetupUs;

      for (let c = 1; c <= chunks; c++) {
        // Device prepares chunk
        cpuSegs.push({ start: t, end: t + tDev, type: 'user', label: 'CPU Free (User Task)' });
        busSegs.push({ start: t, end: t + tDev, type: 'idle', label: 'Bus Idle' });
        events.push({
          start: t,
          end: t + tDev,
          cpuState: 'USER TASK (FREE)',
          devState: 'BUSY',
          busOwner: 'FREE',
          dmaState: 'WAITING DREQ',
          chunk: c - 1,
          msg: `Chunk ${c}/${chunks}: Device preparing data; CPU runs user programs; DMAC awaits DREQ.`
        });
        t += tDev;

        // DMA transfers chunk over bus (CPU stays free!)
        cpuSegs.push({ start: t, end: t + tBus, type: 'user', label: 'CPU Free (User Task)' });
        busSegs.push({ start: t, end: t + tBus, type: 'dma', label: 'DMA Transfer' });
        events.push({
          start: t,
          end: t + tBus,
          cpuState: 'USER TASK (FREE)',
          devState: 'READY',
          busOwner: 'DMA -> RAM',
          dmaState: 'BUS MASTER',
          chunk: c,
          msg: `Chunk ${c}/${chunks}: DMAC acquires System Bus (BREQ/BGNT) and transfers ${p.chunkSizeB} B directly to RAM.`
        });
        t += tBus;
      }

      // Single completion interrupt
      interrupts = 1;
      cpuSegs.push({ start: t, end: t + p.interruptOverheadUs, type: 'isr', label: 'DMA Done ISR' });
      busSegs.push({ start: t, end: t + p.interruptOverheadUs, type: 'idle', label: 'Bus Idle' });
      events.push({
        start: t,
        end: t + p.interruptOverheadUs,
        cpuState: 'ISR (DMA DONE)',
        devState: 'DONE',
        busOwner: 'FREE',
        dmaState: 'DONE (IRQ!)',
        chunk: chunks,
        msg: `All ${chunks} chunks transferred! DMAC raises single completion interrupt (${p.interruptOverheadUs} µs).`
      });
      t += p.interruptOverheadUs;
      cpuBusyUs += p.interruptOverheadUs;
    }

    const totalMs = t / 1000;
    const cpuBusyMs = cpuBusyUs / 1000;
    const cpuFreeMs = Math.max(0, totalMs - cpuBusyMs);
    const cpuUtilPct = totalMs > 0 ? (cpuBusyMs / totalMs) * 100 : 0;
    // Throughput in MB/s (1 MB = 1024 KB, 1 s = 1000 ms)
    const throughputMBs = totalMs > 0 ? (p.transferSizeKB / 1024) / (totalMs / 1000) : 0;

    return {
      mech,
      name: mech === 'polling' ? 'Polling (Programmed I/O)' : mech === 'interrupt' ? 'Interrupt-Driven I/O' : 'DMA (Direct Memory Access)',
      chunks,
      totalUs: t,
      transferTimeMs: totalMs,
      cpuBusyMs,
      cpuFreeMs,
      cpuUtilPct,
      throughputMBs,
      interrupts,
      polls,
      cpuSegs,
      busSegs,
      events
    };
  }

  function runAllSimulations() {
    const p = getParams();
    syncParamLabels(p);
    const polling = simulateMechanism('polling', p);
    const interrupt = simulateMechanism('interrupt', p);
    const dma = simulateMechanism('dma', p);
    state.results = { params: p, polling, interrupt, dma };

    try {
      localStorage.setItem('exp12_last_comparison', JSON.stringify({
        params: p,
        summary: [polling, interrupt, dma].map((r) => ({
          name: r.name,
          transferTimeMs: r.transferTimeMs,
          cpuBusyMs: r.cpuBusyMs,
          cpuUtilPct: r.cpuUtilPct,
          throughputMBs: r.throughputMBs,
          interrupts: r.interrupts,
          polls: r.polls
        }))
      }));
    } catch (_) { /* ignore */ }

    renderResults();
  }

  function renderTimelineTrack(container, title, segs, totalUs, currentTimeUs, rightLabel) {
    // Coalesce adjacent segments of identical type if > 250 segments to keep DOM fast
    let displaySegs = segs;
    if (segs.length > 220) {
      displaySegs = [];
      for (const s of segs) {
        const last = displaySegs[displaySegs.length - 1];
        if (last && last.type === s.type && Math.abs(last.end - s.start) < 0.001) {
          last.end = s.end;
        } else {
          displaySegs.push({ ...s });
        }
      }
    }
    const pctPlayhead = totalUs > 0 ? Math.min(100, (currentTimeUs / totalUs) * 100) : 0;
    const segHtml = displaySegs.map((s) => {
      const w = totalUs > 0 ? ((s.end - s.start) / totalUs) * 100 : 0;
      return `<div class="tl-seg" style="width:${w.toFixed(4)}%;background:${COLORS[s.type] || '#94a3b8'};" title="${s.label}: ${(s.start / 1000).toFixed(3)}–${(s.end / 1000).toFixed(3)} ms"></div>`;
    }).join('');

    const div = document.createElement('div');
    div.className = 'timeline-track-group';
    div.innerHTML = `
      <div class="timeline-track-label">
        <span>${title}</span>
        <span style="font-family:var(--font-family-mono);color:#475569;">${rightLabel}</span>
      </div>
      <div class="timeline-bar">
        ${segHtml}
        <div class="tl-playhead" style="left:${pctPlayhead.toFixed(2)}%;"></div>
      </div>
    `;
    container.appendChild(div);
  }

  function updateArchitectureAtTime(res, tUs) {
    const ev = res.events.find((e) => tUs >= e.start && tUs <= e.end) || res.events[res.events.length - 1];
    if (!ev) return;

    document.getElementById('simClockBadge').textContent =
      `t = ${(tUs / 1000).toFixed(3)} / ${res.transferTimeMs.toFixed(3)} ms`;
    document.getElementById('eventStatusBanner').textContent = ev.msg;

    document.getElementById('svgCpuState').textContent = ev.cpuState;
    document.getElementById('svgDevState').textContent = `STATUS: ${ev.devState}`;
    document.getElementById('svgBusState').textContent = `BUS MASTER: ${ev.busOwner}`;
    document.getElementById('svgDmaState').textContent = ev.dmaState;

    const pct = res.chunks > 0 ? Math.min(100, Math.round((ev.chunk / res.chunks) * 100)) : 0;
    document.getElementById('svgMemProgress').textContent = `${pct}% (${ev.chunk}/${res.chunks} chunks)`;
    document.getElementById('svgMemBar').setAttribute('width', String((pct / 100) * 130));

    // Animate bus packet dot when bus is transferring data
    const dot = document.getElementById('svgBusPacket');
    const isTransfer = ev.busOwner.includes('RAM');
    if (isTransfer) {
      dot.style.opacity = '1';
      dot.setAttribute('fill', ev.busOwner.startsWith('DMA') ? '#10b981' : '#0ea5e9');
      const phase = ((tUs % 200) / 200);
      dot.setAttribute('cx', String(560 - phase * 360));
    } else {
      dot.style.opacity = '0';
    }

    // Highlight active blocks
    document.getElementById('svgCpuBox').setAttribute('stroke',
      ev.cpuState.includes('FREE') ? '#94a3b8' : (ev.cpuState.includes('ISR') ? '#ef4444' : '#2c99ce'));
    document.getElementById('svgDmaBox').setAttribute('stroke',
      ev.dmaState.includes('BUS MASTER') ? '#10b981' : '#94a3b8');
  }

  function renderComparisonCharts(list) {
    const maxTime = Math.max(...list.map((r) => r.transferTimeMs), 0.001);
    const maxCpu = Math.max(...list.map((r) => r.cpuBusyMs), 0.001);
    const maxTp = Math.max(...list.map((r) => r.throughputMBs), 0.001);

    function chartCard(title, items, valFn, unit, maxVal, colorFn) {
      return `
        <div class="chart-card">
          <h4>${title}</h4>
          ${items.map((r) => {
            const v = valFn(r);
            const w = Math.max(2, (v / maxVal) * 100);
            return `
              <div class="bar-row">
                <div class="bar-row-head"><span>${r.name.split(' ')[0]}</span><span>${v.toFixed(3)} ${unit}</span></div>
                <div class="bar-track"><div class="bar-fill" style="width:${w.toFixed(1)}%;background:${colorFn(r)};"></div></div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    const col = (r) => r.mech === 'polling' ? '#f59e0b' : r.mech === 'interrupt' ? '#ef4444' : '#10b981';
    document.getElementById('compareChartsGrid').innerHTML =
      chartCard('Total Transfer Time (lower is better)', list, (r) => r.transferTimeMs, 'ms', maxTime, col) +
      chartCard('CPU Busy Time (lower is better)', list, (r) => r.cpuBusyMs, 'ms', maxCpu, col) +
      chartCard('Effective Throughput (higher is better)', list, (r) => r.throughputMBs, 'MB/s', maxTp, col);
  }

  function renderResults() {
    if (!state.results) return;
    const { polling, interrupt, dma } = state.results;
    const activeMech = state.mode === 'compare' ? dma : state.results[state.mode];

    // Clamp time
    if (state.currentTimeUs > activeMech.totalUs) {
      state.currentTimeUs = activeMech.totalUs;
    }

    // Update architecture & KPIs
    updateArchitectureAtTime(activeMech, state.currentTimeUs);
    document.getElementById('kpiTransferTime').textContent = `${activeMech.transferTimeMs.toFixed(3)} ms`;
    document.getElementById('kpiCpuBusy').textContent = `${activeMech.cpuBusyMs.toFixed(3)} ms (${activeMech.cpuUtilPct.toFixed(1)}%)`;
    document.getElementById('kpiCpuFree').textContent = `${activeMech.cpuFreeMs.toFixed(3)} ms`;
    document.getElementById('kpiThroughput').textContent = `${activeMech.throughputMBs.toFixed(3)} MB/s`;
    document.getElementById('kpiEvents').textContent = `${activeMech.interrupts} IRQ / ${activeMech.polls} Polls`;

    // Render Timelines
    const tlContainer = document.getElementById('timelinesContainer');
    tlContainer.innerHTML = '';
    if (state.mode === 'compare') {
      const maxUs = Math.max(polling.totalUs, interrupt.totalUs, dma.totalUs);
      [polling, interrupt, dma].forEach((r) => {
        renderTimelineTrack(tlContainer, `${r.name} — CPU`, r.cpuSegs, maxUs, state.currentTimeUs, `Busy: ${r.cpuBusyMs.toFixed(3)} ms`);
        renderTimelineTrack(tlContainer, `${r.name} — Bus`, r.busSegs, maxUs, state.currentTimeUs, `Total: ${r.transferTimeMs.toFixed(3)} ms`);
      });
    } else {
      renderTimelineTrack(tlContainer, 'CPU Timeline', activeMech.cpuSegs, activeMech.totalUs, state.currentTimeUs, `Busy: ${activeMech.cpuBusyMs.toFixed(3)} ms (${activeMech.cpuUtilPct.toFixed(1)}%)`);
      renderTimelineTrack(tlContainer, 'System Bus Timeline', activeMech.busSegs, activeMech.totalUs, state.currentTimeUs, `Total: ${activeMech.transferTimeMs.toFixed(3)} ms`);
    }

    // Render Comparison Table & Charts
    const list = [polling, interrupt, dma];
    document.getElementById('compareTableBody').innerHTML = list.map((r) => `
      <tr>
        <td><strong>${r.name}</strong></td>
        <td>${r.transferTimeMs.toFixed(3)} ms</td>
        <td>${r.cpuBusyMs.toFixed(3)} ms</td>
        <td>${r.cpuFreeMs.toFixed(3)} ms</td>
        <td>${r.cpuUtilPct.toFixed(1)}%</td>
        <td>${r.throughputMBs.toFixed(3)} MB/s</td>
        <td>${r.interrupts}</td>
        <td>${r.polls}</td>
      </tr>
    `).join('');
    renderComparisonCharts(list);
  }

  function stepAnimation(dtMs) {
    if (!state.results) return;
    const activeMech = state.mode === 'compare' ? state.results.dma : state.results[state.mode];
    const maxUs = state.mode === 'compare'
      ? Math.max(state.results.polling.totalUs, state.results.interrupt.totalUs, state.results.dma.totalUs)
      : activeMech.totalUs;

    // Scale animation so a typical run takes ~6 seconds at 1x speed
    const rateUsPerMs = (maxUs / 6000) * state.speed;
    state.currentTimeUs += dtMs * rateUsPerMs;
    if (state.currentTimeUs >= maxUs) {
      state.currentTimeUs = maxUs;
      state.playing = false;
    }
    renderResults();
  }

  function animLoop(ts) {
    if (!state.playing) {
      state.lastFrameTs = null;
      return;
    }
    if (state.lastFrameTs !== null) {
      stepAnimation(ts - state.lastFrameTs);
    }
    state.lastFrameTs = ts;
    if (state.playing) {
      state.rafId = requestAnimationFrame(animLoop);
    }
  }

  function init() {
    // Bind parameters
    ['paramTransferKB', 'paramChunkB', 'paramDeviceMBs', 'paramBusMBs', 'paramPollUs', 'paramIntUs', 'paramDmaUs'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => {
        state.playing = false;
        state.currentTimeUs = 0;
        runAllSimulations();
      });
    });

    // Presets
    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const p = PRESETS[btn.getAttribute('data-preset')];
        if (!p) return;
        document.getElementById('paramTransferKB').value = p.transferSizeKB;
        document.getElementById('paramChunkB').value = p.chunkSizeB;
        document.getElementById('paramDeviceMBs').value = p.deviceSpeedMBs;
        document.getElementById('paramBusMBs').value = p.busBandwidthMBs;
        document.getElementById('paramPollUs').value = p.pollIntervalUs;
        document.getElementById('paramIntUs').value = p.interruptOverheadUs;
        document.getElementById('paramDmaUs').value = p.dmaSetupUs;
        state.playing = false;
        state.currentTimeUs = 0;
        runAllSimulations();
      });
    });

    // Mode tabs
    document.querySelectorAll('.mode-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.mode = btn.getAttribute('data-mode');
        state.playing = false;
        state.currentTimeUs = 0;
        renderResults();
      });
    });

    // Playback
    document.getElementById('btnPlay').addEventListener('click', () => {
      if (!state.results) return;
      const activeMech = state.mode === 'compare' ? state.results.dma : state.results[state.mode];
      const maxUs = state.mode === 'compare'
        ? Math.max(state.results.polling.totalUs, state.results.interrupt.totalUs, state.results.dma.totalUs)
        : activeMech.totalUs;
      if (state.currentTimeUs >= maxUs) state.currentTimeUs = 0;
      state.playing = true;
      state.lastFrameTs = null;
      state.rafId = requestAnimationFrame(animLoop);
    });

    document.getElementById('btnPause').addEventListener('click', () => {
      state.playing = false;
    });

    document.getElementById('btnStep').addEventListener('click', () => {
      state.playing = false;
      stepAnimation(300);
    });

    document.getElementById('btnReset').addEventListener('click', () => {
      state.playing = false;
      state.currentTimeUs = 0;
      renderResults();
    });

    document.getElementById('simSpeedSelect').addEventListener('change', (e) => {
      state.speed = Number(e.target.value);
    });

    // Exports
    document.getElementById('btnExportCsv').addEventListener('click', () => {
      if (!state.results) return;
      const list = [state.results.polling, state.results.interrupt, state.results.dma];
      const header = 'Mechanism,TransferTime_ms,CPUBusyTime_ms,CPUFreeTime_ms,CPUUtil_pct,Throughput_MBs,Interrupts,Polls\n';
      const rows = list.map((r) => `${r.name},${r.transferTimeMs.toFixed(4)},${r.cpuBusyMs.toFixed(4)},${r.cpuFreeMs.toFixed(4)},${r.cpuUtilPct.toFixed(2)},${r.throughputMBs.toFixed(4)},${r.interrupts},${r.polls}`).join('\n');
      window.VLabUI.triggerDownload('io_management_comparison.csv', header + rows, 'text/csv');
    });

    document.getElementById('btnExportJson').addEventListener('click', () => {
      if (!state.results) return;
      window.VLabUI.triggerDownload('io_management_comparison.json', JSON.stringify(state.results, null, 2), 'application/json');
    });

    runAllSimulations();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
