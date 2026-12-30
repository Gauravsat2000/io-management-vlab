# Lab Manual — Problem 12: I/O Management and Data Transfer

**Subject Matter Expert:** Dr. V. Prem Prakash (`vpremprakash@dei.ac.in`), Dayalbagh Educational Institute  
**Developers:** Gaurav Satsangi (ID: 2301373) & Gagan Singh (ID: 2301372), Dayalbagh Educational Institute  

## 1. Aim
To model, animate, and compare **Polling (Programmed I/O)**, **Interrupt-Driven I/O**, and **Direct Memory Access (DMA)** in a simplified computer system (CPU, Main Memory, Device Controller, DMA Controller, and System Bus) under identical timing assumptions, and to measure CPU & Bus timelines, total transfer time, CPU busy time, and throughput.

## 2. Timing Equations (Identical Assumptions)
For transfer size $S$, chunk size $B_{\text{chunk}}$, $N = \lceil S / B_{\text{chunk}} \rceil$, device speed $R_{\text{dev}}$, and bus bandwidth $R_{\text{bus}}$:

- $T_{\text{dev}} = B_{\text{chunk}} / R_{\text{dev}}$
- $T_{\text{bus}} = B_{\text{chunk}} / R_{\text{bus}}$
- **Polling:** $T_{\text{total}} = T_{\text{init}} + N \cdot (\lceil T_{\text{dev}} / T_{\text{poll}} \rceil T_{\text{poll}} + T_{\text{bus}})$, $T_{\text{CPU}} = T_{\text{total}}$
- **Interrupt-Driven I/O:** $T_{\text{total}} = T_{\text{init}} + N \cdot (T_{\text{dev}} + T_{\text{int}} + T_{\text{bus}})$, $T_{\text{CPU}} = T_{\text{init}} + N \cdot (T_{\text{int}} + T_{\text{bus}})$
- **DMA:** $T_{\text{total}} = T_{\text{dma\_setup}} + N \cdot (T_{\text{dev}} + T_{\text{bus}}) + T_{\text{int}}$, $T_{\text{CPU}} = T_{\text{dma\_setup}} + T_{\text{int}}$
- **Throughput:** $\Theta = S / T_{\text{total}}$
- **CPU Utilization:** $U_{\text{CPU}} = (T_{\text{CPU}} / T_{\text{total}}) \times 100\%$

## 3. Procedure
1. Open `index.html` and read the Aim and Theory (`theory.html`).
2. Complete the Pretest (`pretest.html`).
3. Open `simulation.html` and test presets (*Medium Disk*, *Slow Sensor*, *Fast NVMe*, *High Interrupt Overhead*).
4. Animate CPU involvement, device readiness, and DMA bus transfers using Play / Step.
5. Compare all three mechanisms in the **Compare All 3 Timelines** view and export CSV/JSON results.
6. Complete the Posttest (`posttest.html`) and Feedback (`feedback.html`).
