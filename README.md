<div align="center">

  <a href="https://chetanraj13.github.io/Datacentres_Analysis/">
    <img src="assets/hero-banner.gif" alt="India AI Data Centre Sustainability Dashboard" width="100%" />
  </a>

  <br /><br />

  <p>
    <a href="https://chetanraj13.github.io/Datacentres_Analysis/">
      <img src="https://img.shields.io/badge/LIVE_DASHBOARD-GitHub_Pages-10B981?style=for-the-badge&logo=githubpages&logoColor=white" alt="Live Dashboard on GitHub Pages" />
    </a>
    <img src="https://img.shields.io/badge/Campuses-118_Tracked-38BDF8?style=for-the-badge" alt="118 Tracked Campuses" />
    <img src="https://img.shields.io/badge/Districts-643_Mapped-F59E0B?style=for-the-badge" alt="643 Districts Mapped" />
    <img src="https://img.shields.io/badge/Over--Exploited-8_%2F_30_Host_Districts-F43F5E?style=for-the-badge" alt="8 Over-Exploited Districts" />
  </p>

  <p>
    <img src="https://img.shields.io/badge/Leaflet.js-GIS_Choropleth-199900?style=flat-square&logo=leaflet&logoColor=white" alt="Leaflet.js" />
    <img src="https://img.shields.io/badge/Chart.js-9_Analytical_Charts-FF6384?style=flat-square&logo=chartdotjs&logoColor=white" alt="Chart.js" />
    <img src="https://img.shields.io/badge/Data-CGWB_2025_%7C_JJM_%7C_Climate_%7C_Energy-22D3EE?style=flat-square" alt="Data Sources" />
    <img src="https://img.shields.io/badge/Zero_Build-HTML5_%2F_CSS3_%2F_ES6+-6366F1?style=flat-square" alt="Zero Build" />
    <img src="https://img.shields.io/badge/TISS_Mumbai-Dissertation-A5B4FC?style=flat-square" alt="TISS Dissertation" />
  </p>

  <p>
    <strong>Evaluating the spatial collision between India's booming AI data-centre pipeline (9,363 MW planned — 6.8× live IT load) and district-level groundwater, energy, and climate constraints across 643 districts.</strong>
  </p>

  <p>
    <a href="https://chetanraj13.github.io/Datacentres_Analysis/"><strong>🌐 Open Live Dashboard</strong></a> ·
    <a href="#-key-findings-scorecard"><strong>KPI Scorecard</strong></a> ·
    <a href="#-animated-data-insights"><strong>Data Insights</strong></a> ·
    <a href="#-features"><strong>Features</strong></a> ·
    <a href="#-architecture"><strong>Architecture</strong></a>
  </p>

</div>

---

## 📊 Key Findings Scorecard

<div align="center">
  <img src="assets/kpi-scorecard.png" alt="Key Findings Scorecard from summary_stats.json" width="100%" />
</div>

---

## 📈 Animated Data Insights

<div align="center">
  <img src="assets/insights-showcase.gif" alt="Animated Data Insights — Top Host States, MW Pipeline, and Over-Exploited Districts" width="100%" />
  <br />
  <sub><em>Generated directly from <code>summary_stats.json</code> (CGWB 2025 Dynamic Groundwater Assessment + tracked facility database).</em></sub>
</div>

<br />

### Highlight: 8 Host Districts Already Over-Exploited for Groundwater (`> 100%`)

| District | State | Extraction Stage | CGWB Category |
| :--- | :--- | :---: | :---: |
| **Gurugram** | Haryana | **`194.6%`** | Over-Exploited |
| **Bengaluru Urban** | Karnataka | **`177.3%`** | Over-Exploited |
| **Bengaluru Rural** | Karnataka | **`146.8%`** | Over-Exploited |
| **Chennai** | Tamil Nadu | **`121.7%`** | Over-Exploited |
| **Indore** | Madhya Pradesh | **`118.0%`** | Over-Exploited |
| **Gandhinagar** | Gujarat | **`111.3%`** | Over-Exploited |
| **Sonipat** | Haryana | **`108.7%`** | Over-Exploited |
| **Gautam Buddha Nagar** | Uttar Pradesh | **`105.2%`** | Over-Exploited |

> **CGWB 2025 breakdown across 30 assessed host districts:** `18 Safe` · `3 Semi-Critical` · `1 Critical` · **`8 Over-Exploited`**

---

## ✨ Features

- **🗺️ Interactive Map Explorer:** Nationwide choropleth across **643 districts of India** shaded by CGWB 2025 groundwater extraction rates.
- **📍 118 Tracked Campuses:** Facility markers sized by IT load capacity (MW), clearly distinguishing **90 verified ground coordinates (`76.3%`)** from centroid approximations.
- **🔍 Dynamic Multi-Filter Bar:** Search by facility, operator, or district; filter by State, CGWB stress category, and coordinate precision.
- **📊 Summary Analytics:** **10 KPI summary cards** and **9 Chart.js visualizations** covering state campus counts, live vs planned MW pipeline, Jal Jeevan Mission tap-water vulnerability, urban tier concentration, energy headroom, DISCOM scores, and extreme heat / wet-bulb risk.

---

## 🏗️ Architecture

<div align="center">
  <img src="assets/architecture.png" alt="Zero-Build Geospatial Web Architecture" width="100%" />
</div>

<br />

```mermaid
flowchart LR
    A["Public Data<br/>(CGWB 2025 · Energy<br/>Climate · JJM)"] --> B["Pre-Processed JSON<br/>& 643-District GeoJSON"]
    B --> C["Leaflet.js Map<br/>+ 9 Chart.js Views"]
    C --> D["GitHub Actions<br/>→ GitHub Pages"]
```

---

## 🚀 Run Locally

No build tools, Node.js, or bundlers required:

```bash
git clone https://github.com/ChetanRaj13/Datacentres_Analysis.git
cd Datacentres_Analysis
# Open index.html directly in your browser, or run a lightweight server:
python -m http.server 8000
```

---

<div align="center">

  ### 🌐 Live Interactive Dashboard
  **[https://chetanraj13.github.io/Datacentres_Analysis/](https://chetanraj13.github.io/Datacentres_Analysis/)**

  <br />

  <sub>
    <strong>Chetan Raj</strong> · TISS Mumbai Dissertation · B.S. Analytics &amp; Sustainability Studies
  </sub>

</div>
