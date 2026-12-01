/**
 * climate.js — Regional Climate Context Layer for India AI Data Centre Dashboard
 * Handles 50-year Bayesian GEV extreme temperatures, wet-bulb psychrometrics, and historical heat days
 * Tech stack: Plain vanilla JavaScript, Leaflet, no framework
 * Rules: Context data only, strictly non-evaluative, no risk scores, no weights, no forecasts.
 */

(function (window) {
  'use strict';

  // Explicit Reconciliation Lookup for district/state matching to GeoJSON 2011 boundaries
  const RECONCILIATION_MAP = {
    'anakapalli': { district: 'visakhapatnam', state: 'andhra pradesh' },
    'chengalpattu': { district: 'kanchipuram', state: 'tamil nadu' }
  };

  // 5-class breaks per prompt specification (Display classes only; not thresholds of risk)
  const BREAKS = {
    // Option 1: Temperature 50-year return level (Bayesian GEV median, °C)
    // Breaks: <40, 40-42, 42-44, 44-46, >=46
    opt1: [
      { max: 40.0, color: '#ffedd5', label: '< 40.0 °C' },
      { max: 42.0, color: '#fdba74', label: '40.0 – 42.0 °C' },
      { max: 44.0, color: '#fb923c', label: '42.0 – 44.0 °C' },
      { max: 46.0, color: '#ea580c', label: '44.0 – 46.0 °C' },
      { max: Infinity, color: '#9a3412', label: '≥ 46.0 °C' }
    ],
    // Option 2: Wet-bulb 50-year return level (Bayesian GEV median, °C)
    // Breaks: <26, 26-28, 28-29.5, 29.5-30.5, >=30.5
    opt2: [
      { max: 26.0, color: '#ccfbf1', label: '< 26.0 °C' },
      { max: 28.0, color: '#5eead4', label: '26.0 – 28.0 °C' },
      { max: 29.5, color: '#14b8a6', label: '28.0 – 29.5 °C' },
      { max: 30.5, color: '#0f766e', label: '29.5 – 30.5 °C' },
      { max: Infinity, color: '#134e4a', label: '≥ 30.5 °C' }
    ],
    // Option 3: Historical mean days at or above 40 °C (1991–2020)
    // Breaks: 0, 0.1-5, 5-10, 10-20, >=20
    // Note: Class 5-10 days is currently empty across the 29 hosting districts.
    opt3: [
      { max: 0.0, color: '#fef9c3', label: '0 days/year' },
      { max: 5.0, color: '#fde047', label: '0.1 – 5.0 days/year' },
      { max: 10.0, color: '#eab308', label: '5.0 – 10.0 days/year (empty)' },
      { max: 20.0, color: '#ca8a04', label: '10.0 – 20.0 days/year' },
      { max: Infinity, color: '#854d0e', label: '≥ 20.0 days/year' }
    ]
  };

  const ClimateLayer = {
    map: null,
    districtsLayer: null,
    geojsonData: null,
    climateData: null,
    allIndiaData: null,
    metadata: null,
    activeOption: 1, // 1: Temp 50-yr, 2: Wet-bulb 50-yr, 3: Days >= 40 °C
    isClimateActive: false,
    caveatOverlayLayer: null,
    defaultFooterHtml: null,

    // Initialize the module
    init: async function (map, districtsLayer, geojsonData) {
      this.map = map;
      this.districtsLayer = districtsLayer;
      this.geojsonData = geojsonData;

      this.injectHatchPattern();
      await this.loadData();
      this.setupControls();
      this.captureDefaultFooter();
    },

    // Inject SVG hatch pattern for MCMC convergence / fit caveats
    injectHatchPattern: function () {
      if (!this.map) return;
      const pane = this.map.getPanes ? this.map.getPanes().overlayPane : null;
      let svg = pane ? pane.querySelector('svg') : null;
      if (!svg) {
        const container = document.getElementById('leaflet-map-container');
        if (container) svg = container.querySelector('svg');
      }
      if (!svg) {
        setTimeout(() => this.injectHatchPattern(), 200);
        return;
      }
      let defs = svg.querySelector('defs');
      if (!defs) {
        defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        svg.insertBefore(defs, svg.firstChild);
      }
      if (!defs.querySelector('#climate-fit-hatch')) {
        const pattern = document.createElementNS('http://www.w3.org/2000/svg', 'pattern');
        pattern.setAttribute('id', 'climate-fit-hatch');
        pattern.setAttribute('patternUnits', 'userSpaceOnUse');
        pattern.setAttribute('width', '8');
        pattern.setAttribute('height', '8');
        pattern.setAttribute('patternTransform', 'rotate(45)');

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', '0');
        line.setAttribute('y1', '0');
        line.setAttribute('x2', '0');
        line.setAttribute('y2', '8');
        line.setAttribute('stroke', '#1e293b');
        line.setAttribute('stroke-width', '1.8');
        line.setAttribute('opacity', '0.75');
        pattern.appendChild(line);

        defs.appendChild(pattern);
      }
    },

    // Load climate_districts.json and climate_all_india.json with offline file:// fallback
    loadData: async function () {
      try {
        const res = await fetch('climate_districts.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        this.climateData = data.districts || data;
        this.metadata = data.metadata || null;
        console.log('[ClimateLayer] Loaded climate_districts.json via fetch():', Object.keys(this.climateData).length, 'districts');
      } catch (err) {
        console.warn('[ClimateLayer] fetch("climate_districts.json") failed, attempting data_bundle fallback:', err.message);
        if (window.DATA_BUNDLE && window.DATA_BUNDLE.climateData) {
          const bundleData = window.DATA_BUNDLE.climateData;
          this.climateData = bundleData.districts || bundleData;
          this.metadata = bundleData.metadata || null;
          console.log('[ClimateLayer] Loaded climate data from local data_bundle.js fallback');
        } else {
          console.error('[ClimateLayer] No climate data available');
        }
      }

      try {
        const resAll = await fetch('climate_all_india.json');
        if (!resAll.ok) throw new Error(`HTTP ${resAll.status}`);
        const allData = await resAll.json();
        this.allIndiaData = allData.districts || allData;
        console.log('[ClimateLayer] Loaded climate_all_india.json via fetch():', Object.keys(this.allIndiaData).length, 'non-hosting districts');
      } catch (err) {
        if (window.DATA_BUNDLE && window.DATA_BUNDLE.climateAllIndiaData) {
          const bAll = window.DATA_BUNDLE.climateAllIndiaData;
          this.allIndiaData = bAll.districts || bAll;
          console.log('[ClimateLayer] Loaded all-India IMD fallback from data_bundle.js');
        }
      }
    },

    // Capture default footer attribution
    captureDefaultFooter: function () {
      const footer = document.querySelector('.site-footer') || document.querySelector('footer');
      if (footer && !this.defaultFooterHtml) {
        this.defaultFooterHtml = footer.innerHTML;
      }
    },

    // Resolve GeoJSON feature to climate district records
    // Handles split districts where two hosting districts share a 2011 parent feature
    getDistrictRecords: function (rawDistrict, rawState) {
      if (!this.climateData) return [];
      const dClean = (rawDistrict || '').toLowerCase().trim();
      const sClean = (rawState || '').toLowerCase().trim();

      const results = [];
      for (const key in this.climateData) {
        const rec = this.climateData[key];
        const rDist = (rec.district || '').toLowerCase().trim();
        const rState = (rec.state || '').toLowerCase().trim();
        const gjDist = (rec.gj_district_name || '').toLowerCase().trim();
        const gjState = (rec.gj_state_name || '').toLowerCase().trim();

        if ((rDist === dClean && rState === sClean) ||
            (gjDist === dClean && gjState === sClean)) {
          results.push(rec);
        }
      }
      // Ensure the parent district (exact polygon match) is always first
      results.sort((a, b) => {
        const aExact = (a.district || '').toLowerCase().trim() === dClean;
        const bExact = (b.district || '').toLowerCase().trim() === dClean;
        if (aExact && !bExact) return -1;
        if (!aExact && bExact) return 1;
        return 0;
      });
      return results;
    },

    // Get primary climate record for polygon styling
    getPrimaryRecord: function (rawDistrict, rawState) {
      const records = this.getDistrictRecords(rawDistrict, rawState);
      if (records.length === 0) return null;
      // If exact district matches, prefer it; otherwise return first
      const dClean = (rawDistrict || '').toLowerCase().trim();
      const exact = records.find(r => (r.district || '').toLowerCase().trim() === dClean);
      return exact || records[0];
    },

    // Lookup IMD 1.0° climate record for non-hosting districts
    getNonHostingRecord: function (rawDistrict, rawState) {
      if (!this.allIndiaData) return null;
      const key = `${(rawState || '').toLowerCase().trim()}|${(rawDistrict || '').toLowerCase().trim()}`;
      return this.allIndiaData[key] || null;
    },

    // Setup UI Controls & Event Listeners
    setupControls: function () {
      const btnGw = document.getElementById('btn-layer-gw');
      const btnEnergy = document.getElementById('btn-layer-energy');
      const btnClimate = document.getElementById('btn-layer-climate');

      if (btnClimate) {
        btnClimate.addEventListener('click', () => {
          if (window.EnergyLayer && window.EnergyLayer.isEnergyActive) {
            window.EnergyLayer.setMode(false);
          }
          this.setMode(true);
        });
      }

      // Deactivate Climate when Groundwater or Energy are selected
      if (btnGw) {
        btnGw.addEventListener('click', () => {
          if (this.isClimateActive) this.setMode(false);
        });
      }
      if (btnEnergy) {
        btnEnergy.addEventListener('click', () => {
          if (this.isClimateActive) this.setMode(false);
        });
      }

      // Climate Option Buttons (1, 2, 3)
      const optButtons = document.querySelectorAll('.climate-opt-btn');
      optButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          const opt = parseInt(btn.getAttribute('data-climate-opt'), 10);
          this.setSubOption(opt);
        });
      });
    },

    // Switch Climate Layer mode (true: active, false: inactive)
    setMode: function (isClimate) {
      this.isClimateActive = isClimate;

      const btnGw = document.getElementById('btn-layer-gw');
      const btnEnergy = document.getElementById('btn-layer-energy');
      const btnClimate = document.getElementById('btn-layer-climate');
      const subnav = document.getElementById('climate-subnav');
      const gwLegend = document.querySelector('.map-floating-legends .legend-card:first-child');
      const energyLegendContainer = document.getElementById('energy-legend-container');
      const climateLegendContainer = document.getElementById('climate-legend-container');

      if (isClimate) {
        if (btnGw) btnGw.classList.remove('active');
        if (btnEnergy) btnEnergy.classList.remove('active');
        if (btnClimate) btnClimate.classList.add('active');

        // Hide other legends & subnavs
        if (gwLegend) gwLegend.style.display = 'none';
        if (energyLegendContainer) energyLegendContainer.style.display = 'none';
        const energySub = document.getElementById('energy-subnav');
        if (energySub) energySub.style.display = 'none';

        // Show climate controls & legend
        if (subnav) subnav.style.display = 'flex';
        this.renderClimateLegend();
        if (climateLegendContainer) climateLegendContainer.style.display = 'flex';

        this.applyClimateStyle();
        this.updateFooterAttribution(true);
      } else {
        if (btnClimate) btnClimate.classList.remove('active');
        if (subnav) subnav.style.display = 'none';
        if (climateLegendContainer) climateLegendContainer.style.display = 'none';

        this.removeCaveatOverlay();
        this.updateFooterAttribution(false);

        // If Energy is not active either, restore Groundwater view
        if (!window.EnergyLayer || !window.EnergyLayer.isEnergyActive) {
          if (btnGw) btnGw.classList.add('active');
          if (gwLegend) gwLegend.style.display = 'block';
          this.revertGroundwaterStyle();
        }
      }
    },

    // Switch between Sub-options (1, 2, 3)
    setSubOption: function (opt) {
      this.activeOption = opt;

      const optButtons = document.querySelectorAll('.climate-opt-btn');
      optButtons.forEach(btn => {
        const bOpt = parseInt(btn.getAttribute('data-climate-opt'), 10);
        if (bOpt === opt) {
          btn.classList.add('active');
          btn.setAttribute('aria-selected', 'true');
        } else {
          btn.classList.remove('active');
          btn.setAttribute('aria-selected', 'false');
        }
      });

      this.applyClimateStyle();
      this.renderClimateLegend();
    },

    // Get color for a value based on active option
    getValueColor: function (val) {
      if (val === null || val === undefined || isNaN(val)) {
        return '#cbd5e1'; // Not assessed
      }
      const scale = this.activeOption === 1 ? BREAKS.opt1 :
                    this.activeOption === 2 ? BREAKS.opt2 : BREAKS.opt3;

      for (let i = 0; i < scale.length; i++) {
        if (val <= scale[i].max) {
          return scale[i].color;
        }
      }
      return scale[scale.length - 1].color;
    },

    // Get feature style for Leaflet GeoJSON
    getFeatureStyle: function (feature) {
      const p = feature.properties || {};
      const records = this.getDistrictRecords(p.district, p.state);

      if (records.length === 0) {
        // Non-hosting districts: Color all 616 districts for all 3 options
        // Opt 1 & 3 via IMD 1.0° grid, Opt 2 via NASA POWER MERRA-2 (~50 km)
        if (this.activeOption === 1 || this.activeOption === 2 || this.activeOption === 3) {
          const nonHost = this.getNonHostingRecord(p.district, p.state);
          if (nonHost) {
            const nhVal = this.activeOption === 1
              ? nonHost.temp_rl50_bayesian_median_C
              : this.activeOption === 2
              ? nonHost.wetbulb_rl50_bayesian_median_C
              : nonHost.mean_days_ge_40C_1991_2020;
            if (nhVal != null && Number.isFinite(Number(nhVal))) {
              const nhColor = this.getValueColor(Number(nhVal));
              return {
                fillColor: nhColor,
                weight: 0.7,
                opacity: 0.85,
                color: '#ffffff',
                fillOpacity: 0.76
              };
            }
          }
        }
        // Fallback if record missing: Clean neutral grey
        return {
          fillColor: '#e2e8f0',
          weight: 0.6,
          opacity: 0.75,
          color: '#cbd5e1',
          fillOpacity: 0.45
        };
      }

      // Hosting district: Color by active metric value of the fill/parent district
      const primary = this.getPrimaryRecord(p.district, p.state) || records[0];
      let val = null;
      if (this.activeOption === 1) {
        val = primary.temp_rl50_bayesian_median_C;
      } else if (this.activeOption === 2) {
        val = primary.wetbulb_rl50_bayesian_median_C;
      } else {
        val = primary.mean_days_ge_40C_1991_2020;
      }

      const fillColor = this.getValueColor(val);

      // Check if the district shown by the fill has land_fraction < 0.95
      const hasCoastalCaveat = primary.land_fraction !== null && primary.land_fraction < 0.95;

      if (hasCoastalCaveat) {
        // Small dotted outline for coastal grid cell with water fraction
        return {
          fillColor: fillColor,
          weight: 2.2,
          opacity: 1.0,
          color: '#0284c7', // Coastal ocean blue
          dashArray: '3, 4',
          fillOpacity: 0.88
        };
      }

      return {
        fillColor: fillColor,
        weight: 1.5,
        opacity: 1.0,
        color: '#ffffff',
        fillOpacity: 0.88
      };
    },

    // Apply Climate styling, tooltips, and caveat overlay
    applyClimateStyle: function () {
      if (!this.districtsLayer) return;

      const self = this;
      this.districtsLayer.options.style = function (feat) {
        return self.getFeatureStyle(feat);
      };

      this.districtsLayer.eachLayer(layer => {
        const feat = layer.feature;
        if (!feat) return;

        const style = self.getFeatureStyle(feat);
        layer.setStyle(style);

        // Update hover tooltip for Climate view
        const tooltipHtml = self.generateTooltipHtml(feat.properties);
        layer.unbindTooltip();
        layer.bindTooltip(tooltipHtml, {
          sticky: true,
          opacity: 0.98,
          className: 'leaflet-custom-tooltip climate-tooltip'
        });
      });

      this.renderCaveatOverlay();
    },

    // Render hatched caveat overlay layer for Raipur and Ranga Reddy
    renderCaveatOverlay: function () {
      this.removeCaveatOverlay();
      if (!this.map || !this.geojsonData) return;

      const self = this;
      const caveatFeatures = this.geojsonData.features.filter(f => {
        const p = f.properties || {};
        const records = self.getDistrictRecords(p.district, p.state);
        return records.some(r => r.fit_status === 'MARGINAL' || r.fit_status === 'CONVERGED_POOR_FIT');
      });

      if (caveatFeatures.length === 0) return;

      this.caveatOverlayLayer = L.geoJSON({
        type: 'FeatureCollection',
        features: caveatFeatures
      }, {
        pane: 'districtsPane',
        style: function () {
          return {
            fillColor: 'url(#climate-fit-hatch)',
            fillOpacity: 0.85,
            weight: 0,
            stroke: false,
            interactive: false
          };
        }
      }).addTo(this.map);
    },

    // Remove caveat overlay layer
    removeCaveatOverlay: function () {
      if (this.caveatOverlayLayer && this.map) {
        this.map.removeLayer(this.caveatOverlayLayer);
        this.caveatOverlayLayer = null;
      }
    },

    // Revert to default Groundwater layer styling and tooltips
    revertGroundwaterStyle: function () {
      if (!this.districtsLayer || !window.MapView) return;

      const self = this;
      this.districtsLayer.options.style = function (feat) {
        const props = (feat && feat.properties) || {};
        const color = props.color || (window.MapView && window.MapView.getCategoryColor ? window.MapView.getCategoryColor(props.category) : '#2b9a66');
        return {
          fillColor: color,
          weight: 0.8,
          opacity: 0.9,
          color: '#ffffff',
          fillOpacity: 0.68,
          dashArray: null
        };
      };

      this.districtsLayer.eachLayer(layer => {
        const feat = layer.feature;
        if (!feat) return;
        const props = feat.properties || {};
        const color = props.color || window.MapView.getCategoryColor(props.category);

        layer.setStyle({
          fillColor: color,
          weight: 0.8,
          opacity: 0.9,
          color: '#ffffff',
          fillOpacity: 0.68,
          dashArray: null
        });

        // Restore original groundwater tooltip
        const stageStr = props.stage_of_extraction_pct !== null && props.stage_of_extraction_pct !== undefined
          ? `${props.stage_of_extraction_pct}%`
          : 'Hilly / Unassessed (<70%)';

        const hostBadge = props.is_datacenter_host
          ? `<div style="font-size:10px; font-weight:700; color:#2563eb; text-transform:uppercase; margin-top:2px;">Data Centre Host (${props.dc_count} campuses)</div>`
          : '';

        layer.unbindTooltip();
        layer.bindTooltip(`
          <div style="font-family:'Inter', sans-serif;">
            <strong style="font-size:13px; font-family:'Bricolage Grotesque', sans-serif;">${props.district}</strong>
            <div style="font-size:11px; color:#666;">${props.state}</div>
            <div style="margin-top:4px; font-size:11px;">Extraction: <strong>${stageStr}</strong></div>
            <div style="font-size:11px; color:${props.color || '#2b9a66'}; font-weight:600;">${props.category_label || 'Safe'}</div>
            ${hostBadge}
          </div>
        `, { sticky: true, opacity: 0.98, className: 'leaflet-custom-tooltip' });
      });
    },

    // Generate Hover Card (Tooltip) HTML strictly adhering to Step 4 specs
    generateTooltipHtml: function (props) {
      const records = this.getDistrictRecords(props.district, props.state);

      if (records.length === 0) {
        const nh = this.getNonHostingRecord(props.district, props.state);
        if (nh) {
          const tMed = nh.temp_rl50_bayesian_median_C;
          const tP05 = nh.temp_rl50_bayesian_p05_C;
          const tP95 = nh.temp_rl50_bayesian_p95_C;
          const tW = nh.temp_rl50_bayesian_width_C;
          const d40 = nh.mean_days_ge_40C_1991_2020;
          const tAnn = nh.mean_annual_max_temp_1991_2020_C;
          const tr = nh.temp_trend_degC_per_decade;

          let optHtml = '';
          if (this.activeOption === 1) {
            optHtml = `
              <div style="margin:4px 0; font-size:12px; font-weight:700; color:#9a3412;">
                50-Yr Extreme: ${tMed.toFixed(2)} [${tP05.toFixed(2)}, ${tP95.toFixed(2)}] °C
                <span style="font-size:10px; font-weight:500; color:#64748b;">(width: ${tW.toFixed(2)} °C)</span>
              </div>
              <div style="font-size:11px; color:#334155; line-height:1.4;">
                <div>Mean Annual Max (1991–2020): <strong>${tAnn.toFixed(2)} °C</strong></div>
                <div>Trend: <strong>${tr >= 0 ? '+' : ''}${tr.toFixed(2)} °C/decade</strong></div>
                <div>Mean days ≥ 40 °C: <strong>${d40.toFixed(1)} days/yr</strong></div>
              </div>
            `;
          } else if (this.activeOption === 2) {
            const wMed = nh.wetbulb_rl50_bayesian_median_C;
            const wP05 = nh.wetbulb_rl50_bayesian_p05_C;
            const wP95 = nh.wetbulb_rl50_bayesian_p95_C;
            const wW = nh.wetbulb_rl50_bayesian_width_C;
            const wAnn = nh.mean_annual_max_wetbulb_1991_2020_C;
            const wTr = nh.wetbulb_trend_degC_per_decade;
            if (wMed != null && Number.isFinite(Number(wMed))) {
              optHtml = `
                <div style="margin:4px 0; font-size:12px; font-weight:700; color:#1d4ed8;">
                  50-Yr Wet-Bulb Extreme: ${Number(wMed).toFixed(2)} [${Number(wP05).toFixed(2)}, ${Number(wP95).toFixed(2)}] °C
                  <span style="font-size:10px; font-weight:500; color:#64748b;">(width: ${Number(wW).toFixed(2)} °C)</span>
                </div>
                <div style="font-size:11px; color:#334155; line-height:1.4;">
                  <div>Mean Annual Max Wet-Bulb (1991–2020): <strong>${Number(wAnn).toFixed(2)} °C</strong></div>
                  <div>Wet-Bulb Trend (1981–2025): <strong>${wTr >= 0 ? '+' : ''}${Number(wTr).toFixed(2)} °C/decade</strong></div>
                  <div>IMD 1° 50-Yr Tmax: <strong>${tMed.toFixed(2)} °C</strong></div>
                </div>
              `;
            } else {
              optHtml = `
                <div style="margin-top:6px; font-size:11px; color:#475569; font-style:italic;">
                  Wet-bulb not assessed for this non-hosting district.
                </div>
              `;
            }
          } else {
            optHtml = `
              <div style="margin:4px 0; font-size:12px; font-weight:700; color:#854d0e;">
                Days ≥ 40 °C (1991–2020 mean): ${d40.toFixed(1)} days/year
              </div>
              <div style="font-size:11px; color:#334155; line-height:1.4;">
                <div>50-Yr Tmax Extreme: <strong>${tMed.toFixed(2)} °C</strong></div>
                <div>Mean Annual Max (1991–2020): <strong>${tAnn.toFixed(2)} °C</strong></div>
              </div>
            `;
          }

          const nhBadge = this.activeOption === 2
            ? 'NASA MERRA-2 (~50 km)'
            : 'IMD 1° (~100 km)';
          const nhFooter = this.activeOption === 2
            ? 'Non-hosting district · NASA POWER MERRA-2 (1981–2025, Stull 2011)'
            : 'Non-hosting district · IMD 1.0° daily Tmax (1951–2025)';

          return `
            <div style="font-family:'Inter', sans-serif; min-width:220px; max-width:320px; white-space:normal; word-wrap:break-word; overflow-wrap:break-word; line-height:1.4;">
              <div style="display:flex; justify-content:space-between; align-items:baseline; gap:6px;">
                <strong style="font-size:13px; font-family:'Bricolage Grotesque', sans-serif;">${props.district}</strong>
                <span style="font-size:9.5px; font-weight:700; color:#475569; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:4px; padding:1px 5px; white-space:nowrap;">${nhBadge}</span>
              </div>
              <div style="font-size:11px; color:#64748b;">${props.state}</div>
              ${optHtml}
              <div style="margin-top:5px; font-size:10px; color:#64748b;">${nhFooter}</div>
            </div>
          `;
        }

        return `
          <div style="font-family:'Inter', sans-serif; min-width:180px; max-width:320px; white-space:normal; word-wrap:break-word; overflow-wrap:break-word; line-height:1.4;">
            <strong style="font-size:13px; font-family:'Bricolage Grotesque', sans-serif;">${props.district}</strong>
            <div style="font-size:11px; color:#64748b;">${props.state}</div>
            <div style="margin-top:6px; font-size:11.5px; color:#475569; font-style:italic;">Climate not assessed for this district</div>
            <div style="font-size:10px; color:#94a3b8;">Outside 29 data-centre hosting districts</div>
          </div>
        `;
      }

      const primary = this.getPrimaryRecord(props.district, props.state) || records[0];

      // Shared 2011 boundary notice if this polygon covers multiple hosting districts
      let sharedNotice = '';
      if (records.length > 1) {
        const parentDist = primary.district;
        sharedNotice = `
          <div style="font-size:11px; font-weight:600; color:#334155; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:4px; padding:5px 8px; margin-bottom:8px; line-height:1.35; white-space:normal; word-break:break-word;">
            Shared 2011 boundary: this polygon covers two hosting districts. Colour shows ${parentDist}.
          </div>
        `;
      }

      // Render details for each hosting district in this polygon
      const cardsHtml = records.map(rec => this.formatSingleDistrictCard(rec)).join('<div style="border-top:1px dashed #cbd5e1; margin:8px 0;"></div>');

      return `<div style="font-family:'Inter', sans-serif; min-width:260px; max-width:320px; white-space:normal; word-wrap:break-word; overflow-wrap:break-word; line-height:1.4;">${sharedNotice}${cardsHtml}</div>`;
    },

    // Format single district card content
    formatSingleDistrictCard: function (rec) {
      const dist = rec.district;
      const state = rec.state;

      // Option primary metric line
      let mainMetricHtml = '';
      if (this.activeOption === 1) {
        const med = rec.temp_rl50_bayesian_median_C;
        const p05 = rec.temp_rl50_bayesian_p05_C;
        const p95 = rec.temp_rl50_bayesian_p95_C;
        const w = rec.temp_rl50_bayesian_width_C;
        mainMetricHtml = `
          <div style="margin:4px 0; font-size:12px; font-weight:700; color:#9a3412;">
            50-Yr Extreme: ${med.toFixed(2)} [${p05.toFixed(2)}, ${p95.toFixed(2)}] °C
            <span style="font-size:10px; font-weight:500; color:#64748b;">(width: ${w.toFixed(2)} °C)</span>
          </div>
        `;
      } else if (this.activeOption === 2) {
        const med = rec.wetbulb_rl50_bayesian_median_C;
        const p05 = rec.wetbulb_rl50_bayesian_p05_C;
        const p95 = rec.wetbulb_rl50_bayesian_p95_C;
        const w = rec.wetbulb_rl50_bayesian_width_C;
        mainMetricHtml = `
          <div style="margin:4px 0; font-size:12px; font-weight:700; color:#0f766e;">
            50-Yr Wet-Bulb: ${med.toFixed(2)} [${p05.toFixed(2)}, ${p95.toFixed(2)}] °C
            <span style="font-size:10px; font-weight:500; color:#64748b;">(width: ${w.toFixed(2)} °C)</span>
          </div>
        `;
      } else {
        const d40 = rec.mean_days_ge_40C_1991_2020;
        mainMetricHtml = `
          <div style="margin:4px 0; font-size:12px; font-weight:700; color:#854d0e;">
            Days ≥ 40 °C (1991–2020 mean): ${d40.toFixed(1)} days/year
          </div>
        `;
      }

      // Secondary details for options 1 and 2
      let detailsHtml = '';
      if (this.activeOption === 1 || this.activeOption === 2) {
        const annMax = this.activeOption === 1 ? rec.mean_annual_max_temp_1991_2020_C : rec.mean_annual_max_wetbulb_1991_2020_C;
        const trend = this.activeOption === 1 ? rec.temp_trend_degC_per_decade : rec.wetbulb_trend_degC_per_decade;
        const trP05 = this.activeOption === 1 ? rec.temp_trend_p05 : rec.wetbulb_trend_p05;
        const trP95 = this.activeOption === 1 ? rec.temp_trend_p95 : rec.wetbulb_trend_p95;
        const d40 = rec.mean_days_ge_40C_1991_2020;

        detailsHtml = `
          <div style="font-size:11px; color:#334155; line-height:1.4; margin-top:4px;">
            <div>Mean Annual Max (1991–2020): <strong>${annMax.toFixed(2)} °C</strong></div>
            <div>Trend: <strong>${trend >= 0 ? '+' : ''}${trend.toFixed(2)} °C/decade</strong> [${trP05.toFixed(2)}, ${trP95.toFixed(2)}]</div>
            <div>Mean days ≥ 40 °C: <strong>${d40.toFixed(1)} days/yr</strong></div>
          </div>
        `;
      }

      // Elevated cell pressure adjustment (> 500m)
      let elevHtml = '';
      if (rec.elevation_flag_ge_500m === 'YES' || rec.elevation_flag_ge_500m === true) {
        const pAdj = rec.mean_annual_max_wetbulb_pressure_adj_C;
        const pDiff = rec.pressure_wetbulb_diff_C;
        const elev = rec.grid_elevation_m;
        elevHtml = `
          <div style="font-size:10.5px; color:#0284c7; background:#f0f9ff; padding:3px 6px; border-radius:3px; margin-top:5px; border-left:2px solid #0284c7;">
            <strong>Elevated cell (${elev} m):</strong> Pressure-adjusted wet-bulb <strong>${pAdj.toFixed(2)} °C</strong> (${pDiff >= 0 ? '+' : ''}${pDiff.toFixed(2)} °C psychrometric diff)
          </div>
        `;
      }

      // Fit Line with plain wording
      let fitHtml = '';
      const rhat = rec.bayesian_rhat_max;
      const ess = rec.bayesian_ess_eff;
      const qq = rec.wetbulb_qq_corr;

      if (rec.fit_status === 'CONVERGED') {
        fitHtml = `
          <div style="font-size:10.5px; color:#16a34a; margin-top:4px;">
            ● Fit: <strong>CONVERGED</strong> (R-hat ${rhat.toFixed(4)}, ESS ${Math.round(ess).toLocaleString()})
          </div>
        `;
      } else if (rec.fit_status === 'MARGINAL') {
        fitHtml = `
          <div style="font-size:10.5px; color:#b45309; background:#fffbeb; padding:3px 6px; border-radius:3px; margin-top:4px; border:1px solid #fde68a;">
            ⚠ <strong>R-hat ${rhat.toFixed(4)} is just above the 1.01 target</strong>, treat intervals as approximate (ESS ${Math.round(ess).toLocaleString()})
          </div>
        `;
      } else if (rec.fit_status === 'CONVERGED_POOR_FIT') {
        fitHtml = `
          <div style="font-size:10.5px; color:#b45309; background:#fffbeb; padding:3px 6px; border-radius:3px; margin-top:4px; border:1px solid #fde68a;">
            ⚠ <strong>wet-bulb distribution fit is weaker (QQ ${qq.toFixed(4)})</strong>, treat as less reliable (R-hat ${rhat.toFixed(4)})
          </div>
        `;
      }

      // Cross-check Line (IMD 1° gridded max temperature)
      let crossCheckHtml = '';
      if (rec.imd_fallback_50yr_tmax_bayesian_median_C !== null && rec.imd_fallback_50yr_tmax_bayesian_median_C !== undefined) {
        const imdMed = rec.imd_fallback_50yr_tmax_bayesian_median_C;
        const imdP05 = rec.imd_fallback_50yr_tmax_bayesian_p05_C;
        const imdP95 = rec.imd_fallback_50yr_tmax_bayesian_p95_C;
        const imdLbl = rec.imd_fallback_label || '~100 km cell, temperature only, coarse';
        crossCheckHtml = `
          <div style="font-size:10.5px; color:#475569; margin-top:4px;">
            Cross-check: IMD 1° gridded max temp 50-yr <strong>${imdMed.toFixed(2)} [${imdP05.toFixed(2)}, ${imdP95.toFixed(2)}] °C</strong> (${imdLbl})
          </div>
        `;
      }

      // Coastal Cell Note
      let coastalHtml = '';
      if (dist === 'Mumbai Suburban') {
        coastalHtml = `
          <div style="font-size:10px; color:#0369a1; background:#f0f9ff; padding:3px 6px; border-radius:3px; margin-top:5px; font-style:italic;">
            Coastal cell with 13.7% water; ERA5 daily maximum temperature runs below NASA MERRA-2 there, so this value is likely an underestimate for inland parts.
          </div>
        `;
      } else if (dist === 'Anakapalli') {
        coastalHtml = `
          <div style="font-size:10px; color:#0369a1; background:#f0f9ff; padding:3px 6px; border-radius:3px; margin-top:5px; font-style:italic;">
            Coastal cell with 5.8% water (land fraction 94.2%); maritime boundary layer influences grid cell.
          </div>
        `;
      }

      return `
        <div>
          <div style="display:flex; justify-content:space-between; align-items:baseline;">
            <strong style="font-size:13px; font-family:'Bricolage Grotesque', sans-serif;">${dist}</strong>
            <span style="font-size:11px; color:#64748b;">${state}</span>
          </div>
          ${mainMetricHtml}
          ${detailsHtml}
          ${elevHtml}
          ${fitHtml}
          ${crossCheckHtml}
          ${coastalHtml}
        </div>
      `;
    },

    // Compute data centre counts for each Climate legend class and caveat flag
    getCategoryCounts: function () {
      const list = (window.MapView && window.MapView.getFilteredFacilities)
        ? window.MapView.getFilteredFacilities()
        : (window.MapView && window.MapView.facilitiesData) || [];

      const scale = this.activeOption === 1 ? BREAKS.opt1 :
                    this.activeOption === 2 ? BREAKS.opt2 : BREAKS.opt3;
      const bins = scale.map(() => 0);
      let notAssessed = 0;
      let fitCaveat = 0;
      let coastal = 0;
      let shared = 0;

      list.forEach(dc => {
        const rawDist = (dc.district || '').trim();
        if (!rawDist) {
          notAssessed++;
          return;
        }
        const recs = this.getDistrictRecords(rawDist, dc.state);
        if (!recs || recs.length === 0) {
          notAssessed++;
          return;
        }
        const primary = this.getPrimaryRecord(rawDist, dc.state) || recs[0];
        let val = null;
        if (this.activeOption === 1) val = primary.temp_rl50_bayesian_median_C;
        else if (this.activeOption === 2) val = primary.wetbulb_rl50_bayesian_median_C;
        else val = primary.mean_days_ge_40C_1991_2020;

        if (val === null || val === undefined || isNaN(val)) {
          notAssessed++;
        } else {
          let placed = false;
          for (let i = 0; i < scale.length; i++) {
            if (val <= scale[i].max) {
              bins[i]++;
              placed = true;
              break;
            }
          }
          if (!placed) bins[bins.length - 1]++;
        }

        if (primary.fit_status === 'MARGINAL' || primary.fit_status === 'CONVERGED_POOR_FIT') fitCaveat++;
        if (primary.land_fraction !== null && primary.land_fraction < 0.95) coastal++;
        const dLow = rawDist.toLowerCase();
        if (dLow === 'kanchipuram' || dLow === 'chengalpattu' || dLow === 'visakhapatnam' || dLow === 'anakapalli') {
          shared++;
        }
      });

      return { bins, notAssessed, fitCaveat, coastal, shared };
    },

    // Format DC count badge HTML respecting global showCategoryCounts toggle
    formatCountBadge: function (n) {
      const show = !window.MapView || window.MapView.showCategoryCounts !== false;
      const cls = ['legend-dc-badge'];
      if (n === 0) cls.push('is-zero');
      if (!show) cls.push('is-hidden');
      return `<span class="${cls.join(' ')}">${n} ${n === 1 ? 'DC' : 'DCs'}</span>`;
    },

    // Render Climate Legend
    renderClimateLegend: function () {
      let legendContainer = document.getElementById('climate-legend-container');
      if (!legendContainer) {
        legendContainer = document.createElement('div');
        legendContainer.id = 'climate-legend-container';
        const mapSection = document.getElementById('map-view') || document.body;
        mapSection.appendChild(legendContainer);
      }

      if (!this.isClimateActive) {
        legendContainer.style.display = 'none';
        return;
      }
      legendContainer.style.display = 'flex';

      let legendCard = document.getElementById('climate-legend-card');
      if (!legendCard) {
        legendCard = document.createElement('div');
        legendCard.id = 'climate-legend-card';
        legendCard.className = 'legend-card climate-legend';
        legendContainer.appendChild(legendCard);
      }

      const activeScale = this.activeOption === 1 ? BREAKS.opt1 :
                          this.activeOption === 2 ? BREAKS.opt2 : BREAKS.opt3;

      const optTitle = this.activeOption === 1 ? 'Temperature Extreme (50-Yr Return Level)' :
                       this.activeOption === 2 ? 'Wet-Bulb Extreme (50-Yr Return Level)' :
                       'Days ≥ 40 °C (1991–2020 Mean)';

      const optSubtitle = this.activeOption === 1
        ? 'Non-stationary Bayesian GEV posterior median (°C, ref year 2026). All 643 districts coloured: 29 hosting districts via ERA5-Land (~10 km), 616 non-hosting via IMD 1.0° (~100 km).'
        : this.activeOption === 2
        ? 'Non-stationary Bayesian GEV posterior median (°C, ref year 2026). All 643 districts coloured: 29 hosting districts via ERA5-Land (~10 km), 616 non-hosting via NASA POWER MERRA-2 (~50 km).'
        : 'Mean annual days per year ≥ 40 °C (1991–2020). All 643 districts coloured: 29 hosting districts via ERA5-Land (~10 km), 616 non-hosting via IMD 1.0° (~100 km).';

      const notAssessedLabel = 'Unmapped / No data (2 district-less DCs on centroid fallback)';

      const counts = this.getCategoryCounts();
      const showCounts = !window.MapView || window.MapView.showCategoryCounts !== false;
      const countBarHtml = `
        <div class="legend-count-bar">
          <span>Data centre count by class</span>
          <button type="button" class="legend-count-toggle ${showCounts ? 'active' : ''}" data-count-toggle="climate" aria-pressed="${showCounts ? 'true' : 'false'}">DC counts: ${showCounts ? 'ON' : 'OFF'}</button>
        </div>
      `;

      const scaleItemsHtml = activeScale.map((item, idx) => `
        <div class="climate-legend-item">
          <span class="climate-swatch" style="background:${item.color};"></span>
          <span>${item.label}</span>
          ${this.formatCountBadge(counts.bins[idx])}
        </div>
      `).join('');

      legendCard.innerHTML = `
        <div class="legend-title">
          <div style="display:flex; align-items:flex-start; gap:6px; flex:1 1 auto;">
            <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${activeScale[3].color}; margin-top:3px; flex-shrink:0;"></span>
            <span style="line-height:1.35;">${optTitle}</span>
          </div>
          <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
            <button class="info-btn" id="btn-climate-info" aria-label="Explain climate metrics" title="Explain climate metrics">i</button>
          </div>
        </div>
        <div class="legend-body">
          <div class="legend-subtitle" style="word-break:break-word; line-height:1.35;">${optSubtitle}</div>
          ${countBarHtml}
          <div class="legend-scale-climate">
            ${scaleItemsHtml}
            <div class="climate-legend-item">
              <span class="climate-swatch swatch-fit-hatch"></span>
              <span>Fit caveat (R-hat > 1.01 or poor QQ fit; see hover card)</span>
              ${this.formatCountBadge(counts.fitCaveat)}
            </div>
            <div class="climate-legend-item">
              <span class="climate-swatch swatch-coastal-dotted"></span>
              <span>Coastal cell with water fraction (land fraction < 95%)</span>
              ${this.formatCountBadge(counts.coastal)}
            </div>
            <div class="climate-legend-item">
              <span class="climate-swatch swatch-shared-boundary"></span>
              <span>Shared 2011 boundary: two hosting districts in one polygon (Kanchipuram + Chengalpattu; Visakhapatnam + Anakapalli). Fill shows the parent district; the card shows both.</span>
              ${this.formatCountBadge(counts.shared)}
            </div>
            <div class="climate-legend-item">
              <span class="climate-swatch" style="background:#e2e8f0;"></span>
              <span>${notAssessedLabel}</span>
              ${this.formatCountBadge(counts.notAssessed)}
            </div>
          </div>

          <div class="legend-caveat-note" style="margin-top:8px; font-size:10px; color:#475569; line-height:1.35; border-top:1px solid #e2e8f0; padding-top:6px; word-break:break-word;">
            <div>Regional context at about 10 km (ERA5-Land grid). Not site microclimate. Not for engineering design values.</div>
            <div style="margin-top:3px;">Class breaks are display classes, not risk scores. 50-year values are model estimates with wide uncertainty.</div>
            <div style="margin-top:3px;">Never combine with water or energy risk scores.</div>
          </div>

          <div class="legend-source-text" style="margin-top:6px; font-size:9.5px; color:#64748b; word-break:break-word; line-height:1.3;">
            Weather data by Open-Meteo.com (ERA5-Land, ECMWF, CC BY 4.0). IMD 1° gridded and NASA POWER MERRA-2 used as cross-checks.
          </div>
        </div>
      `;

      // Setup Info Modal Listener
      const infoBtn = document.getElementById('btn-climate-info');
      if (infoBtn) {
        infoBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.showInfoModal();
        });
      }

      // Legend Category Counts Toggle
      const climateCountToggle = legendCard.querySelector('[data-count-toggle="climate"]');
      if (climateCountToggle) {
        climateCountToggle.addEventListener('click', (e) => {
          e.stopPropagation();
          if (window.MapView && window.MapView.toggleCategoryCounts) {
            window.MapView.toggleCategoryCounts();
          }
        });
      }
    },

    // Show plain-language explanation modal
    showInfoModal: function () {
      let modal = document.getElementById('climate-info-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'climate-info-modal';
        modal.className = 'climate-info-modal-backdrop';
        document.body.appendChild(modal);
      }

      modal.innerHTML = `
        <div class="climate-info-modal-content">
          <div class="climate-info-modal-header">
            <h3>Regional Climate Context & Extreme Values</h3>
            <button class="climate-info-modal-close" id="btn-climate-info-close">&times;</button>
          </div>
          <div class="climate-info-modal-body">
            <h4>What does a "50-year extreme" mean?</h4>
            <p>A 50-year return level is an atmospheric extreme expected to be exceeded on average once every 50 years (a 2% annual exceedance probability), estimated using non-stationary Generalized Extreme Value (GEV) statistical theory evaluated for target reference year 2026. It is <strong>not a dynamic weather forecast</strong>, but a statistical characterization of tail risk from 76 years (1950–2025) of hourly ERA5-Land reanalysis data.</p>
            
            <h4>What does the 90% credible interval [p05, p95] mean?</h4>
            <p>The interval reflects model parameter uncertainty from the Bayesian MCMC sampling (48 chains, 10,000 steps). There is a 90% posterior probability that the true 50-year return level lies between p05 and p95. A wider interval indicates higher parameter uncertainty, typically due to historical variability or distribution tail properties.</p>
            
            <h4>Why is wet-bulb temperature shown?</h4>
            <p>Wet-bulb temperature ($T_w$) measures the lowest temperature reachable by evaporative water cooling, combining air heat and humidity. For AI data centres, wet-bulb dictates cooling tower heat rejection limits and economizer availability. Elevated wet-bulb regimes severely restrict thermodynamic efficiency and escalate cooling power draw.</p>
            
            <h4>Important Governance & Design Boundary</h4>
            <p>Regional context at about 10 km (ERA5-Land grid). Not site microclimate. Not for engineering design values.</p>
            <p>This dataset provides regional macroclimatic context at ~10 km scale. It does not resolve urban street canyons or facility microclimates, must <strong>never be combined with energy or water risk scores</strong>, and is not an ASHRAE site engineering design sizing value.</p>
          </div>
        </div>
      `;

      modal.style.display = 'flex';
      const closeBtn = document.getElementById('btn-climate-info-close');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => { modal.style.display = 'none'; });
      }
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.style.display = 'none';
      });
    },

    // Update footer attribution strictly per Step 5
    // Inspect District in side drawer for Climate Mode
    inspectDistrict: function (props) {
      const panel = document.getElementById('map-inspector');
      const title = document.getElementById('inspector-title');
      const subtitle = document.getElementById('inspector-subtitle');
      const content = document.getElementById('inspector-content');

      if (!panel || !title || !content) return;

      const records = this.getDistrictRecords(props.district, props.state);

      if (records.length === 0) {
        const nh = this.getNonHostingRecord(props.district, props.state);
        if (nh) {
          title.textContent = props.district;
          subtitle.textContent = `${props.state} · IMD 1.0° Tmax (1951–2025) & NASA MERRA-2 Wet-Bulb (1981–2025)`;
          const tr = nh.temp_trend_degC_per_decade;
          const hasWb = nh.wetbulb_rl50_bayesian_median_C != null && Number.isFinite(Number(nh.wetbulb_rl50_bayesian_median_C));
          const wbSection = hasWb ? `
            <div style="margin-top:10px; padding-top:10px; border-top:1px dashed #cbd5e1;">
              <div style="font-weight:700; color:#1d4ed8; font-size:13px; margin-bottom:4px;">
                50-Yr Extreme Wet-Bulb: ${Number(nh.wetbulb_rl50_bayesian_median_C).toFixed(2)} [${Number(nh.wetbulb_rl50_bayesian_p05_C).toFixed(2)}, ${Number(nh.wetbulb_rl50_bayesian_p95_C).toFixed(2)}] °C
              </div>
              <div>Mean Annual Max Wet-Bulb (1991–2020): <strong>${Number(nh.mean_annual_max_wetbulb_1991_2020_C).toFixed(2)} °C</strong></div>
              <div>Wet-Bulb Trend (1981–2025): <strong>${nh.wetbulb_trend_degC_per_decade >= 0 ? '+' : ''}${Number(nh.wetbulb_trend_degC_per_decade).toFixed(2)} °C/decade</strong> [${Number(nh.wetbulb_trend_p05).toFixed(2)}, ${Number(nh.wetbulb_trend_p95).toFixed(2)}]</div>
            </div>
          ` : '';
          content.innerHTML = `
            <div style="background:var(--surface-bone); padding:14px; border-radius:var(--radius-md); font-size:12px; color:#334155; margin-top:10px; line-height:1.5;">
              <div style="font-weight:700; color:#9a3412; font-size:13px; margin-bottom:6px;">
                50-Yr Extreme Temperature: ${nh.temp_rl50_bayesian_median_C.toFixed(2)} [${nh.temp_rl50_bayesian_p05_C.toFixed(2)}, ${nh.temp_rl50_bayesian_p95_C.toFixed(2)}] °C
              </div>
              <div>Mean Annual Max (1991–2020): <strong>${nh.mean_annual_max_temp_1991_2020_C.toFixed(2)} °C</strong></div>
              <div>Decadal Trend (1951–2025): <strong>${tr >= 0 ? '+' : ''}${tr.toFixed(2)} °C/decade</strong> [${nh.temp_trend_p05.toFixed(2)}, ${nh.temp_trend_p95.toFixed(2)}]</div>
              <div>Mean Days ≥ 40 °C (1991–2020): <strong>${nh.mean_days_ge_40C_1991_2020.toFixed(1)} days/year</strong></div>
              ${wbSection}
              <div style="margin-top:8px; padding-top:8px; border-top:1px dashed #cbd5e1; font-size:11px; color:#64748b;">
                <strong>Non-hosting district:</strong> Temperature from IMD 1.0° daily Tmax (~100 km cell at ${nh.imd_grid_lat}°N, ${nh.imd_grid_lon}°E). Wet-bulb from NASA POWER MERRA-2 (~50 km cell, Stull 2011 from T2M_MAX &amp; T2MDEW, 1981–2025${hasWb ? `, R-hat ${Number(nh.wetbulb_rhat_max).toFixed(4)}` : ''}). Tmax R-hat: ${nh.bayesian_rhat_max.toFixed(4)}.
              </div>
            </div>
          `;
          panel.classList.add('open');
          return;
        }

        title.textContent = props.district;
        subtitle.textContent = `${props.state} · Outside Hosting Districts`;
        content.innerHTML = `
          <div style="background:var(--surface-bone); padding:16px; border-radius:var(--radius-md); font-size:12.5px; color:#475569; margin-top:12px;">
            <strong>Climate not assessed for this district</strong>
            <p style="margin:8px 0 0 0; font-size:11.5px; color:#64748b; line-height:1.4;">
              Detailed non-stationary GEV extreme value modeling (~10 km ERA5-Land reanalysis) was compiled specifically for the 29 data-centre hosting districts.
            </p>
          </div>
        `;
        panel.classList.add('open');
        return;
      }

      title.textContent = props.district;
      subtitle.textContent = `${props.state} · Regional Climate Context (~10 km Grid)`;

      const sectionsHtml = records.map(rec => {
        const dist = rec.district;
        const state = rec.state;
        const tMed = rec.temp_rl50_bayesian_median_C;
        const tP05 = rec.temp_rl50_bayesian_p05_C;
        const tP95 = rec.temp_rl50_bayesian_p95_C;
        const tW = rec.temp_rl50_bayesian_width_C;

        const wMed = rec.wetbulb_rl50_bayesian_median_C;
        const wP05 = rec.wetbulb_rl50_bayesian_p05_C;
        const wP95 = rec.wetbulb_rl50_bayesian_p95_C;
        const wW = rec.wetbulb_rl50_bayesian_width_C;

        const d40 = rec.mean_days_ge_40C_1991_2020;
        const tAnn = rec.mean_annual_max_temp_1991_2020_C;
        const wAnn = rec.mean_annual_max_wetbulb_1991_2020_C;

        const tTrend = rec.temp_trend_degC_per_decade;
        const tTrP05 = rec.temp_trend_p05;
        const tTrP95 = rec.temp_trend_p95;

        const wTrend = rec.wetbulb_trend_degC_per_decade;
        const wTrP05 = rec.wetbulb_trend_p05;
        const wTrP95 = rec.wetbulb_trend_p95;

        const rhat = rec.bayesian_rhat_max;
        const ess = rec.bayesian_ess_eff;
        const qq = rec.wetbulb_qq_corr;

        let fitHtml = '';
        if (rec.fit_status === 'CONVERGED') {
          fitHtml = `<span style="color:#16a34a; font-weight:700;">● CONVERGED</span> (R-hat ${rhat.toFixed(4)}, ESS ${Math.round(ess).toLocaleString()})`;
        } else if (rec.fit_status === 'MARGINAL') {
          fitHtml = `<span style="color:#b45309; font-weight:700;">⚠ MARGINAL:</span> R-hat ${rhat.toFixed(4)} is just above the 1.01 target, treat intervals as approximate (ESS ${Math.round(ess).toLocaleString()})`;
        } else if (rec.fit_status === 'CONVERGED_POOR_FIT') {
          fitHtml = `<span style="color:#b45309; font-weight:700;">⚠ CONVERGED (POOR FIT):</span> wet-bulb distribution fit is weaker (QQ ${qq.toFixed(4)}), treat as less reliable`;
        }

        let elevHtml = '';
        if (rec.elevation_flag_ge_500m === 'YES' || rec.elevation_flag_ge_500m === true) {
          const pAdj = rec.mean_annual_max_wetbulb_pressure_adj_C;
          const pDiff = rec.pressure_wetbulb_diff_C;
          const elev = rec.grid_elevation_m;
          elevHtml = `
            <div style="background:#f0f9ff; border:1px solid #bae6fd; border-radius:6px; padding:10px; margin-top:10px; font-size:11.5px; color:#0369a1;">
              <strong>Elevated Terrain (${elev} m elevation):</strong><br>
              Pressure-adjusted wet-bulb: <strong>${pAdj.toFixed(2)} °C</strong> (${pDiff >= 0 ? '+' : ''}${pDiff.toFixed(2)} °C adjustment vs sea-level Stull formula). Reduced atmospheric pressure at elevation raises psychrometric wet-bulb temperature.
            </div>
          `;
        }

        let coastalHtml = '';
        if (dist === 'Mumbai Suburban') {
          coastalHtml = `
            <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:6px; padding:10px; margin-top:10px; font-size:11.5px; color:#15803d; font-style:italic;">
              <strong>Coastal Boundary Caveat:</strong> Coastal cell with 13.7% water; ERA5 daily maximum temperature runs below NASA MERRA-2 there, so this value is likely an underestimate for inland parts.
            </div>
          `;
        } else if (dist === 'Anakapalli') {
          coastalHtml = `
            <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:6px; padding:10px; margin-top:10px; font-size:11.5px; color:#15803d; font-style:italic;">
              <strong>Coastal Boundary Caveat:</strong> Coastal cell with 5.8% water (land fraction 94.2%); maritime boundary layer influences grid cell.
            </div>
          `;
        }

        let crossCheckHtml = '';
        if (rec.imd_fallback_50yr_tmax_bayesian_median_C !== null && rec.imd_fallback_50yr_tmax_bayesian_median_C !== undefined) {
          crossCheckHtml = `
            <div style="font-size:11px; color:#475569; margin-top:8px;">
              <strong>IMD 1° Gridded Cross-Check:</strong> 50-year max temp: <strong>${rec.imd_fallback_50yr_tmax_bayesian_median_C.toFixed(2)} [${rec.imd_fallback_50yr_tmax_bayesian_p05_C.toFixed(2)}, ${rec.imd_fallback_50yr_tmax_bayesian_p95_C.toFixed(2)}] °C</strong> (~100 km cell, temperature only, coarse).
            </div>
          `;
        }

        return `
          <div style="margin-bottom:18px;">
            <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px;">
              <h4 style="margin:0; font-size:14px; font-family:'Bricolage Grotesque', sans-serif; color:#0f172a;">${dist}</h4>
              <span style="font-size:11px; font-family:var(--font-mono); color:#64748b;">${rec.coord_basis}</span>
            </div>

            <div class="inspector-stat-grid" style="grid-template-columns:repeat(2, 1fr); gap:8px;">
              <div class="inspector-stat-box" style="border-left:3px solid #ea580c;">
                <div class="inspector-stat-label">50-YR EXTREME TEMP</div>
                <div class="inspector-stat-value" style="font-size:16px; color:#9a3412;">${tMed.toFixed(2)} °C</div>
                <div style="font-size:10px; color:#64748b;">90% CI: [${tP05.toFixed(2)}, ${tP95.toFixed(2)}]</div>
              </div>
              <div class="inspector-stat-box" style="border-left:3px solid #0f766e;">
                <div class="inspector-stat-label">50-YR EXTREME WET-BULB</div>
                <div class="inspector-stat-value" style="font-size:16px; color:#0f766e;">${wMed.toFixed(2)} °C</div>
                <div style="font-size:10px; color:#64748b;">90% CI: [${wP05.toFixed(2)}, ${wP95.toFixed(2)}]</div>
              </div>
              <div class="inspector-stat-box">
                <div class="inspector-stat-label">DAYS ≥ 40 °C (MEAN)</div>
                <div class="inspector-stat-value" style="font-size:15px; color:#854d0e;">${d40.toFixed(1)} <span style="font-size:11px;">days/yr</span></div>
              </div>
              <div class="inspector-stat-box">
                <div class="inspector-stat-label">MEAN ANNUAL MAX</div>
                <div class="inspector-stat-value" style="font-size:14px; color:#334155;">${tAnn.toFixed(1)}° / ${wAnn.toFixed(1)}° <span style="font-size:10px;">(Tw)</span></div>
              </div>
            </div>

            <div style="background:var(--surface-bone); padding:12px; border-radius:var(--radius-md); font-size:11.5px; color:#334155; margin-top:10px; line-height:1.45;">
              <div><strong>Decadal Trends:</strong> Temp: <strong>${tTrend >= 0 ? '+' : ''}${tTrend.toFixed(2)} °C/dec</strong> [${tTrP05.toFixed(2)}, ${tTrP95.toFixed(2)}] · Wet-Bulb: <strong>${wTrend >= 0 ? '+' : ''}${wTrend.toFixed(2)} °C/dec</strong> [${wTrP05.toFixed(2)}, ${wTrP95.toFixed(2)}]</div>
              <div style="margin-top:6px;"><strong>MCMC Fit Diagnostics:</strong> ${fitHtml}</div>
              ${crossCheckHtml}
            </div>

            ${elevHtml}
            ${coastalHtml}
          </div>
        `;
      }).join('<div style="border-top:1px solid #e2e8f0; margin:16px 0;"></div>');

      content.innerHTML = sectionsHtml;
      panel.classList.add('open');
    },

    updateFooterAttribution: function (isClimate) {
      const footer = document.querySelector('.site-footer') || document.querySelector('footer');
      if (!footer) return;

      if (isClimate) {
        footer.innerHTML = `
          <div>Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" style="color:var(--primary); text-decoration:underline;">Open-Meteo.com</a> (ERA5-Land, ECMWF/Copernicus, CC BY 4.0). NASA POWER (MERRA-2) and IMD gridded temperature used as cross-checks.</div>
          <div style="margin-top:4px; font-size:11px; color:#64748b;">${this.defaultFooterHtml || 'TISS Master Dissertation (2026) · CGWB 2025 Standard · CEA Power Data'}</div>
        `;
      } else {
        if (this.defaultFooterHtml) {
          footer.innerHTML = this.defaultFooterHtml;
        }
      }
    }
  };

  window.ClimateLayer = ClimateLayer;
})(window);
