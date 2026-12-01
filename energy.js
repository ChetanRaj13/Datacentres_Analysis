/**
 * energy.js — Energy Layer Module for India AI Data Centre Dashboard
 * Handles state-level energy demand, firm-capacity headroom, and DISCOM choropleths
 * Tech stack: Plain vanilla JavaScript, Leaflet, no framework
 */

(function (window) {
  'use strict';

  // Explicit Reconciliation Lookup Table for GeoJSON state names (No fuzzy matching)
  const RECONCILIATION_MAP = {
    'Jammu & Kashmir': 'UT of J&K and Ladakh',
    'Arunanchal Pradesh': 'Arunachal Pradesh',
    'Andaman & Nicobar Island': 'Andaman & Nicobar'
  };

  // Excluded entities from spatial comparisons per protocol
  const EXCLUDED_ENTITIES = ['Andaman & Nicobar', 'Lakshadweep', 'DVC'];

  const EnergyLayer = {
    map: null,
    districtsLayer: null,
    geojsonData: null,
    energyData: null,
    activeOption: 1, // 1: Demand, 2: Firm Headroom, 3: Total incl RE, 4: DISCOM, 5: Planned DC Load % of Peak
    activeOption5Basis: 'it', // 'it' or 'facility'
    isEnergyActive: false,
    unmatchedStates: new Set(),

    // Initialize the module
    init: async function (map, districtsLayer, geojsonData) {
      this.map = map;
      this.districtsLayer = districtsLayer;
      this.geojsonData = geojsonData;

      this.injectHatchPattern();
      await this.loadData();
      this.setupControls();
      this.auditStateMatches();
    },

    // Inject SVG hatch pattern for private DISCOMs into Leaflet's SVG pane
    injectHatchPattern: function () {
      if (!this.map) return;
      const pane = this.map.getPanes ? this.map.getPanes().overlayPane : null;
      if (!pane) return;
      let svg = pane.querySelector('svg');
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
      if (!defs.querySelector('#private-discom-hatch')) {
        const pattern = document.createElementNS('http://www.w3.org/2000/svg', 'pattern');
        pattern.setAttribute('id', 'private-discom-hatch');
        pattern.setAttribute('patternUnits', 'userSpaceOnUse');
        pattern.setAttribute('width', '10');
        pattern.setAttribute('height', '10');
        pattern.setAttribute('patternTransform', 'rotate(45)');

        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('width', '10');
        rect.setAttribute('height', '10');
        rect.setAttribute('fill', '#e0f2fe');
        rect.setAttribute('opacity', '0.7');
        pattern.appendChild(rect);

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', '0');
        line.setAttribute('y1', '0');
        line.setAttribute('x2', '0');
        line.setAttribute('y2', '10');
        line.setAttribute('stroke', '#0284c7');
        line.setAttribute('stroke-width', '2.5');
        pattern.appendChild(line);

        defs.appendChild(pattern);
      }
      if (!defs.querySelector('#dc-no-records-hatch')) {
        const pattern = document.createElementNS('http://www.w3.org/2000/svg', 'pattern');
        pattern.setAttribute('id', 'dc-no-records-hatch');
        pattern.setAttribute('patternUnits', 'userSpaceOnUse');
        pattern.setAttribute('width', '8');
        pattern.setAttribute('height', '8');
        pattern.setAttribute('patternTransform', 'rotate(45)');

        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('width', '8');
        rect.setAttribute('height', '8');
        rect.setAttribute('fill', '#f1f5f9');
        rect.setAttribute('opacity', '0.8');
        pattern.appendChild(rect);

        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', '0');
        line.setAttribute('y1', '0');
        line.setAttribute('x2', '0');
        line.setAttribute('y2', '8');
        line.setAttribute('stroke', '#94a3b8');
        line.setAttribute('stroke-width', '2');
        pattern.appendChild(line);

        defs.appendChild(pattern);
      }
    },

    // Load energy_states.json with fallback to window.DATA_BUNDLE
    loadData: async function () {
      try {
        const res = await fetch('energy_states.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        this.energyData = data.states || data;
        console.log('[EnergyLayer] Loaded energy_states.json via fetch():', Object.keys(this.energyData).length, 'states');
      } catch (err) {
        console.warn('[EnergyLayer] fetch("energy_states.json") failed, attempting fallback:', err.message);
        if (window.DATA_BUNDLE && window.DATA_BUNDLE.energyData) {
          const bundleData = window.DATA_BUNDLE.energyData;
          this.energyData = bundleData.states || bundleData;
          console.log('[EnergyLayer] Loaded energy data from local data_bundle.js fallback');
        } else {
          console.error('[EnergyLayer] No energy data available');
        }
      }
    },

    // Resolve GeoJSON state name to dataset state name
    resolveStateName: function (rawName) {
      if (!rawName) return null;
      const clean = rawName.trim();
      return RECONCILIATION_MAP[clean] || clean;
    },

    // Get state energy record
    getStateRecord: function (rawName) {
      if (!this.energyData) return null;
      const resolved = this.resolveStateName(rawName);
      return this.energyData[resolved] || null;
    },

    // Audit and log all GeoJSON state joins
    auditStateMatches: function () {
      if (!this.geojsonData || !this.energyData) return;
      this.unmatchedStates.clear();

      this.geojsonData.features.forEach(feat => {
        const rawState = feat.properties && feat.properties.state;
        const resolved = this.resolveStateName(rawState);
        if (!this.energyData[resolved]) {
          this.unmatchedStates.add(rawState);
        }
      });

      if (this.unmatchedStates.size > 0) {
        console.warn('[EnergyLayer] Unmatched GeoJSON state names:', Array.from(this.unmatchedStates));
        this.showUnmatchedBanner();
      } else {
        console.log('[EnergyLayer] Unmatched GeoJSON state names: None (0 misses). All 643 district polygons joined successfully.');
      }
    },

    // Display alert banner if any state name fails to join
    showUnmatchedBanner: function () {
      let banner = document.getElementById('energy-unmatched-banner');
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'energy-unmatched-banner';
        banner.className = 'energy-unmatched-banner';
        const mapContainer = document.getElementById('leaflet-map-container');
        if (mapContainer && mapContainer.parentNode) {
          mapContainer.parentNode.insertBefore(banner, mapContainer);
        }
      }
      banner.innerHTML = `
        <strong>Warning:</strong> The following GeoJSON state names failed to join with energy dataset: 
        <em>${Array.from(this.unmatchedStates).join(', ')}</em>
      `;
      banner.style.display = 'block';
    },

    // Setup UI event listeners
    setupControls: function () {
      const btnGw = document.getElementById('btn-layer-gw');
      const btnEnergy = document.getElementById('btn-layer-energy');
      const subnav = document.getElementById('energy-subnav');

      if (btnGw && btnEnergy) {
        btnGw.addEventListener('click', () => this.setMode(false));
        btnEnergy.addEventListener('click', () => this.setMode(true));
      }

      // Sub-option buttons (1 to 5)
      const optButtons = document.querySelectorAll('.energy-opt-btn');
      optButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          const opt = parseInt(btn.getAttribute('data-energy-opt'), 10);
          this.setSubOption(opt);
        });
      });

      // Option 5 basis toggle buttons (IT vs Facility)
      const basisButtons = document.querySelectorAll('.energy-opt-basis-btn');
      basisButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          const basis = btn.getAttribute('data-energy-basis');
          this.setOption5Basis(basis);
        });
      });
    },

    // Switch between Groundwater (false) and Energy (true)
    setMode: function (isEnergy) {
      this.isEnergyActive = isEnergy;
      const btnGw = document.getElementById('btn-layer-gw');
      const btnEnergy = document.getElementById('btn-layer-energy');
      const subnav = document.getElementById('energy-subnav');
      const opt5Sub = document.getElementById('energy-opt5-subgroup');
      const gwLegend = document.querySelector('.map-floating-legends .legend-card:first-child');
      // Energy legend now lives in its own right-side container (#energy-legend-container)
      const energyLegendContainer = document.getElementById('energy-legend-container');

      if (isEnergy) {
        if (btnGw) btnGw.classList.remove('active');
        if (btnEnergy) btnEnergy.classList.add('active');
        if (subnav) subnav.style.display = 'flex';
        if (opt5Sub) opt5Sub.style.display = (this.activeOption === 5) ? 'flex' : 'none';
        if (gwLegend) gwLegend.style.display = 'none';
        if (energyLegendContainer) energyLegendContainer.style.display = 'flex';

        this.applyEnergyStyle();
        this.renderEnergyLegend();
      } else {
        if (btnEnergy) btnEnergy.classList.remove('active');
        if (btnGw) btnGw.classList.add('active');
        if (subnav) subnav.style.display = 'none';
        if (opt5Sub) opt5Sub.style.display = 'none';
        if (energyLegendContainer) energyLegendContainer.style.display = 'none';
        if (gwLegend) gwLegend.style.display = 'block';

        this.revertGroundwaterStyle();
      }
    },

    // Set active Energy sub-option (1, 2, 3, 4, 5)
    setSubOption: function (opt) {
      this.activeOption = opt;

      const optButtons = document.querySelectorAll('.energy-opt-btn');
      optButtons.forEach(btn => {
        const bOpt = parseInt(btn.getAttribute('data-energy-opt'), 10);
        if (bOpt === opt) {
          btn.classList.add('active');
          btn.setAttribute('aria-selected', 'true');
        } else {
          btn.classList.remove('active');
          btn.setAttribute('aria-selected', 'false');
        }
      });

      const opt5Sub = document.getElementById('energy-opt5-subgroup');
      if (opt5Sub) {
        opt5Sub.style.display = (opt === 5) ? 'flex' : 'none';
      }

      this.applyEnergyStyle();
      this.renderEnergyLegend();
    },

    // Set Option 5 active basis ('it' or 'facility')
    setOption5Basis: function (basis) {
      this.activeOption5Basis = basis;

      const basisButtons = document.querySelectorAll('.energy-opt-basis-btn');
      basisButtons.forEach(btn => {
        const bBasis = btn.getAttribute('data-energy-basis');
        if (bBasis === basis) {
          btn.classList.add('active');
          btn.setAttribute('aria-selected', 'true');
        } else {
          btn.classList.remove('active');
          btn.setAttribute('aria-selected', 'false');
        }
      });

      this.applyEnergyStyle();
      this.renderEnergyLegend();
    },

    // Get color and style for district feature under active energy option
    getFeatureStyle: function (feature) {
      const rawState = feature.properties && feature.properties.state;
      const resolvedState = this.resolveStateName(rawState);
      const st = this.getStateRecord(rawState);

      // Check for excluded territories
      if (EXCLUDED_ENTITIES.includes(resolvedState) || !st) {
        return {
          fillColor: '#cbd5e1', // Neutral gray
          weight: 0.8,
          opacity: 0.9,
          color: '#ffffff',
          fillOpacity: 0.65
        };
      }

      let fillColor = '#cbd5e1';
      let fillOpacity = 0.72;

      if (this.activeOption === 1) {
        // Option 1: Energy demand (peak_demand_MW)
        const peak = st.peak_demand_MW;
        if (typeof peak === 'number') {
          if (peak < 2000) fillColor = '#dbeafe'; // < 2,000 MW (Light blue)
          else if (peak < 6000) fillColor = '#93c5fd'; // 2,000 – 6,000 MW
          else if (peak < 15000) fillColor = '#3b82f6'; // 6,000 – 15,000 MW
          else if (peak < 25000) fillColor = '#1d4ed8'; // 15,000 – 25,000 MW
          else fillColor = '#1e1b4b'; // > 25,000 MW (Deep midnight navy)
        }
      } else if (this.activeOption === 2) {
        // Option 2: Demand vs Firm Capacity (supply_score 1 to 5)
        const score = st.supply_score;
        if (score === 1) fillColor = '#e0e7ff'; // >= +10% (Low risk - soft periwinkle)
        else if (score === 2) fillColor = '#a5b4fc'; // +3% to +10% (Lavender)
        else if (score === 3) fillColor = '#818cf8'; // -3% to +3% (Medium periwinkle-blue)
        else if (score === 4) fillColor = '#6366f1'; // -10% to -3% (Deep indigo)
        else if (score === 5) fillColor = '#3730a3'; // < -10% (Darkest violet / severe deficit)
      } else if (this.activeOption === 3) {
        // Option 3: Demand vs total capacity incl. renewables (nameplate)
        // Sequential amber-to-dark-brown ramp with Band 1 lightest and Band 5 darkest
        const score = st.supply_score_total_nameplate;
        if (score === 1) fillColor = '#fef3c7'; // Band 1: >= +10% (lightest amber)
        else if (score === 2) fillColor = '#fcd34d'; // Band 2: +3% to +10%
        else if (score === 3) fillColor = '#f59e0b'; // Band 3: -3% to +3%
        else if (score === 4) fillColor = '#b45309'; // Band 4: -10% to -3%
        else if (score === 5) fillColor = '#78350f'; // Band 5: < -10% (darkest brown)
        else fillColor = '#cbd5e1'; // Excluded or missing
      } else if (this.activeOption === 4) {
        // Option 4: DISCOM ratings
        const score = st.discom_score;
        const isVariant = (resolvedState === 'Delhi' || resolvedState === 'Odisha');

        if (isVariant) {
          // Private DISCOM variant: Hatched SVG pattern
          fillColor = 'url(#private-discom-hatch)';
          fillOpacity = 0.95;
        } else if (score === 1) fillColor = '#cffafe'; // Score >= 85 (Grade A+)
        else if (score === 2) fillColor = '#67e8f9'; // 65-85 (Grade A/B)
        else if (score === 3) fillColor = '#06b6d4'; // 50-65 (Grade B/B-)
        else if (score === 4) fillColor = '#0e7490'; // 35-50 (Grade C)
        else if (score === 5) fillColor = '#164e63'; // < 35 (Grade C-/D)
        else {
          // Non-evaluated / No state-owned DISCOM (9 non-DC states)
          fillColor = '#cbd5e1'; // Neutral gray
        }
      } else if (this.activeOption === 5) {
        // Option 5: Planned data centre load as % of state peak
        const isDcState = (st.data_centre_state === 'Yes' || (typeof st.dc_facility_count === 'number' && st.dc_facility_count > 0));
        if (!isDcState) {
          fillColor = '#cbd5e1'; // Non-data-centre states are grey ("Not applicable")
        } else {
          const isIt = (this.activeOption5Basis === 'it');
          const count = isIt ? parseInt(st.dc_facility_count_it_basis, 10) : parseInt(st.dc_facility_count_facility_basis, 10);
          
          if (count === 0) {
            // Show "No records on this basis" hatch only when basis count is 0
            fillColor = 'url(#dc-no-records-hatch)';
            fillOpacity = 0.95;
          } else {
            // Basis count is 1 or more
            const plannedMw = isIt ? st.dc_planned_it_mw : st.dc_planned_facility_mw_net;
            if (typeof plannedMw === 'number' && plannedMw === 0) {
              // If count is 1 or more but planned MW is 0 (Odisha, IT basis), use lowest class (< 1.0%)
              fillColor = '#f3e8ff';
            } else {
              const rawPct = isIt ? st.dc_planned_it_pct_of_state_peak : st.dc_planned_facility_net_pct_of_state_peak;
              const pct = typeof rawPct === 'number' ? rawPct : parseFloat(rawPct);
              if (isNaN(pct) || pct < 1.0) fillColor = '#f3e8ff'; // < 1.0% (Light lavender)
              else if (pct < 3.0) fillColor = '#d8b4fe'; // 1.0% – 3.0% (Soft purple)
              else if (pct < 10.0) fillColor = '#a855f7'; // 3.0% – 10.0% (Vibrant purple)
              else if (pct < 20.0) fillColor = '#7e22ce'; // 10.0% – 20.0% (Deep purple)
              else fillColor = '#3b0764'; // > 20.0% (Midnight dark plum)
            }
          }
        }
      }

      return {
        fillColor: fillColor,
        weight: 0.8,
        opacity: 0.9,
        color: '#ffffff',
        fillOpacity: fillOpacity
      };
    },

    // Apply energy styling and hover tooltips to all polygons
    applyEnergyStyle: function () {
      if (!this.districtsLayer) return;
      this.injectHatchPattern();

      const self = this;
      this.districtsLayer.options.style = function (feat) {
        return self.getFeatureStyle(feat);
      };

      this.districtsLayer.eachLayer(layer => {
        const feat = layer.feature;
        const style = this.getFeatureStyle(feat);
        layer.setStyle(style);

        // Update hover tooltip for Energy view
        const tooltipHtml = this.generateTooltipHtml(feat.properties);
        layer.unbindTooltip();
        layer.bindTooltip(tooltipHtml, {
          sticky: true,
          opacity: 0.98,
          className: 'leaflet-custom-tooltip energy-tooltip'
        });
      });
    },

    // Revert to default Groundwater layer styling and tooltips
    revertGroundwaterStyle: function () {
      if (!this.districtsLayer || !window.MapView) return;

      const self = this;
      this.districtsLayer.options.style = function (feat) {
        const props = feat.properties || {};
        const color = props.color || window.MapView.getCategoryColor(props.category);
        return {
          fillColor: color,
          weight: 0.8,
          opacity: 0.9,
          color: '#ffffff',
          fillOpacity: 0.68
        };
      };

      this.districtsLayer.eachLayer(layer => {
        const props = layer.feature && layer.feature.properties || {};
        const color = props.color || window.MapView.getCategoryColor(props.category);

        layer.setStyle({
          fillColor: color,
          weight: 0.8,
          opacity: 0.9,
          color: '#ffffff',
          fillOpacity: 0.68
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

    // Generate Hover Card HTML for district in Energy Mode
    generateTooltipHtml: function (props) {
      if (!props) return '';
      const rawState = props.state;
      const resolvedState = this.resolveStateName(rawState);
      const districtName = props.district || 'District';
      const st = this.getStateRecord(rawState);

      const isHost = props.is_datacenter_host;
      const dcBadge = isHost
        ? `<div style="font-size:10px; font-weight:700; color:#2563eb; text-transform:uppercase; margin-top:3px;">
             Data Centre Host (${props.dc_count} campuses)
           </div>`
        : '';

      // Special private utility annotation for Mumbai Suburban and Gautam Buddha Nagar
      let localizedPrivateAlert = '';
      if (districtName === 'Mumbai Suburban' || districtName === 'Gautam Buddha Nagar') {
        const utilStr = districtName === 'Mumbai Suburban' ? 'AEML (Score 99.75, Grade A+)' : 'NPCL (Score 96.18, Grade A+)';
        localizedPrivateAlert = `
          <div style="margin-top:6px; padding:5px 7px; background:#eff6ff; border-left:3px solid #2563eb; border-radius:3px; font-size:10.5px; color:#1e40af; line-height:1.35;">
            <strong>District Alert:</strong> Served by private utility <em>${utilStr} [S]</em>. State-level DISCOM score overstates delivery risk here.
          </div>
        `;
      }

      if (!st || EXCLUDED_ENTITIES.includes(resolvedState)) {
        return `
          <div style="font-family:'Inter', sans-serif; min-width:180px;">
            <strong style="font-size:13px; font-family:'Bricolage Grotesque', sans-serif;">${districtName}</strong>
            <div style="font-size:11px; color:#64748b;">${rawState} <span class="state-data-badge">State-level data</span></div>
            <div style="margin-top:6px; font-size:11.5px; color:#64748b; font-style:italic;">
              ${EXCLUDED_ENTITIES.includes(resolvedState) ? 'Territory excluded from comparison [Protocol]' : 'Energy data not available'}
            </div>
            ${dcBadge}
          </div>
        `;
      }

      let contentHtml = '';

      if (this.activeOption === 1) {
        // Option 1: Energy demand (peak_demand_MW)
        const peak = typeof st.peak_demand_MW === 'number' ? st.peak_demand_MW.toLocaleString() : 'N/A';
        const met = typeof st.peak_met_MW === 'number' ? st.peak_met_MW.toLocaleString() : 'N/A';
        const notMet = typeof st.demand_not_met_MW === 'number' ? st.demand_not_met_MW.toLocaleString() : '0';
        const notMetPct = typeof st.demand_not_met_pct === 'number' ? st.demand_not_met_pct.toFixed(2) : '0.00';

        contentHtml = `
          <div style="margin-top:5px; font-size:11px;">
            <div>State Peak Demand: <strong>${peak} MW</strong> [S]</div>
            <div style="color:#64748b; font-size:10px;">(Apr 2025 to Feb 2026, CEA)</div>
            <div style="margin-top:3px;">Peak Met: <strong>${met} MW</strong></div>
            <div style="color:#64748b; font-size:10px;">Deficit: ${notMet} MW (${notMetPct}%)</div>
          </div>
        `;
      } else if (this.activeOption === 2) {
        // Option 2: Demand vs Firm Capacity (headroom_pct & supply_score)
        const firm = typeof st.firm_capacity_MW === 'number' ? st.firm_capacity_MW.toLocaleString() : 'N/A';
        const peak = typeof st.peak_demand_MW === 'number' ? st.peak_demand_MW.toLocaleString() : 'N/A';
        const met = typeof st.peak_met_MW === 'number' ? st.peak_met_MW.toLocaleString() : 'N/A';
        const headroom = typeof st.headroom_pct === 'number' ? (st.headroom_pct > 0 ? `+${st.headroom_pct.toFixed(2)}%` : `${st.headroom_pct.toFixed(2)}%`) : 'N/A';
        const score = st.supply_score !== null ? st.supply_score : 'N/A';
        const notMetPct = typeof st.demand_not_met_pct === 'number' ? `${st.demand_not_met_pct.toFixed(2)}%` : '0.00%';

        // Reference installed capacity
        const totalInst = typeof st.total_installed_capacity_MW === 'number' ? st.total_installed_capacity_MW.toLocaleString() : 'N/A';
        const resInst = typeof st.res_installed_capacity_MW === 'number' ? st.res_installed_capacity_MW.toLocaleString() : 'N/A';

        // Sensitivity max peak for 14 DC states
        let sensitivityHtml = '';
        if (st.data_centre_state === 'Yes' && typeof st.sensitivity_max_peak_MW === 'number') {
          const sensPeak = st.sensitivity_max_peak_MW.toLocaleString();
          const sensHeadroom = typeof st.sensitivity_max_headroom_pct === 'number' ? (st.sensitivity_max_headroom_pct > 0 ? `+${st.sensitivity_max_headroom_pct.toFixed(2)}%` : `${st.sensitivity_max_headroom_pct.toFixed(2)}%`) : 'N/A';
          const sensScore = st.sensitivity_max_supply_score;
          sensitivityHtml = `
            <div style="margin-top:5px; padding-top:4px; border-top:1px dashed #e2e8f0; font-size:10px; color:#475569;">
              <div><strong>Max-Peak Sensitivity:</strong> ${sensScore} of 5 (${sensHeadroom})</div>
              <div style="font-size:9.5px; color:#64748b; font-style:italic;">Peak: ${sensPeak} MW ("if highest peak used instead")</div>
            </div>
          `;
        }

        contentHtml = `
          <div style="margin-top:5px; font-size:11px; line-height:1.4;">
            <div>Supply Score: <strong style="color:#3730a3; font-size:12px;">Band ${score} of 5</strong> <span style="font-size:9.5px; color:#64748b;">[I: our choice]</span></div>
            <div>Firm Headroom: <strong>${headroom}</strong> (over peak)</div>
            <div style="margin-top:2px;">Firm Capacity: <strong>${firm} MW</strong></div>
            <div>Peak Demand: <strong>${peak} MW</strong></div>
            <div>Peak Met (instantaneous): <strong>${met} MW</strong></div>
            <div style="font-size:9.5px; color:#64748b; font-style:italic;">Instantaneous peak power, not energy in MU/GWh [S]</div>
            <div style="margin-top:4px; padding-top:3px; border-top:1px solid #f1f5f9; font-size:10px; color:#64748b;">
              <em>For reference (nameplate, not firm supply):</em><br>
              Total Installed: ${totalInst} MW | RE: ${resInst} MW
            </div>
            ${sensitivityHtml}
          </div>
        `;
      } else if (this.activeOption === 3) {
        // Option 3: Demand vs total capacity incl. renewables (nameplate)
        const firm = typeof st.firm_capacity_MW === 'number' ? st.firm_capacity_MW.toLocaleString() : 'N/A';
        const peak = typeof st.peak_demand_MW === 'number' ? st.peak_demand_MW.toLocaleString() : 'N/A';
        const met = typeof st.peak_met_MW === 'number' ? st.peak_met_MW.toLocaleString() : 'N/A';
        const headroomTotal = typeof st.headroom_total_pct === 'number' ? (st.headroom_total_pct > 0 ? `+${st.headroom_total_pct.toFixed(2)}%` : `${st.headroom_total_pct.toFixed(2)}%`) : 'N/A';
        const scoreTotal = st.supply_score_total_nameplate !== null && st.supply_score_total_nameplate !== undefined ? st.supply_score_total_nameplate : 'N/A';
        
        const headroomFirm = typeof st.headroom_pct === 'number' ? (st.headroom_pct > 0 ? `+${st.headroom_pct.toFixed(2)}%` : `${st.headroom_pct.toFixed(2)}%`) : 'N/A';
        const scoreFirm = st.supply_score !== null && st.supply_score !== undefined ? st.supply_score : 'N/A';

        const totalInst = typeof st.total_installed_capacity_MW === 'number' ? st.total_installed_capacity_MW.toLocaleString() : 'N/A';
        const resInst = typeof st.res_installed_capacity_MW === 'number' ? st.res_installed_capacity_MW.toLocaleString() : 'N/A';

        // Sensitivity max peak for 14 DC states
        let sensitivityHtml = '';
        if (st.data_centre_state === 'Yes' && typeof st.sensitivity_max_headroom_total_pct === 'number') {
          const sensPeak = typeof st.sensitivity_max_peak_MW === 'number' ? st.sensitivity_max_peak_MW.toLocaleString() : 'N/A';
          const sensHeadroomTotal = st.sensitivity_max_headroom_total_pct > 0 ? `+${st.sensitivity_max_headroom_total_pct.toFixed(2)}%` : `${st.sensitivity_max_headroom_total_pct.toFixed(2)}%`;
          const sensScoreTotal = st.sensitivity_max_supply_score_total_nameplate !== undefined ? st.sensitivity_max_supply_score_total_nameplate : 'N/A';
          sensitivityHtml = `
            <div style="margin-top:5px; padding-top:4px; border-top:1px dashed #e2e8f0; font-size:10px; color:#475569;">
              <div><strong>Max-Peak Sensitivity (Nameplate):</strong> Band ${sensScoreTotal} of 5 (${sensHeadroomTotal})</div>
              <div style="font-size:9.5px; color:#64748b; font-style:italic;">Peak: ${sensPeak} MW ("if highest peak used instead")</div>
            </div>
          `;
        }

        const basisNote = st.total_basis_note || 'Upper bound: nameplate installed capacity incl. wind, solar and biomass; not firm supply [I]';

        contentHtml = `
          <div style="margin-top:5px; font-size:11px; line-height:1.4;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div>Nameplate Score: <strong style="color:#b45309; font-size:12px;">Band ${scoreTotal} of 5</strong></div>
            </div>
            <div style="margin-top:4px; padding:5px 7px; background:#fef3c7; border:1px solid #fde68a; border-radius:4px; font-size:10.5px; line-height:1.4;">
              <div><strong>Nameplate Headroom:</strong> ${headroomTotal} (Band ${scoreTotal})</div>
              <div><strong>Firm Headroom:</strong> ${headroomFirm} (Band ${scoreFirm})</div>
            </div>
            <div style="margin-top:4px;">Total Installed Capacity: <strong>${totalInst} MW</strong></div>
            <div>Renewable Installed (RE): <strong>${resInst} MW</strong></div>
            <div>Firm Capacity: <strong>${firm} MW</strong></div>
            <div>State Peak Demand: <strong>${peak} MW</strong></div>
            <div>Peak Met (instantaneous): <strong>${met} MW</strong></div>
            ${sensitivityHtml}
            <div style="margin-top:5px; padding-top:3px; border-top:1px solid #f1f5f9; font-size:9.5px; color:#64748b; font-style:italic; line-height:1.3;">
              ${basisNote}
            </div>
          </div>
        `;
      } else if (this.activeOption === 4) {
        // Option 4: DISCOM ratings
        const isVariant = (resolvedState === 'Delhi' || resolvedState === 'Odisha');
        const score = st.discom_score;
        const avgScore = typeof st.avg_discom_score === 'number' ? st.avg_discom_score.toFixed(2) : st.avg_discom_score;
        const discomsEvaluated = st.state_owned_discoms_evaluated || 'None';
        const otherDiscoms = st.other_discoms_and_power_departments || '';

        if (isVariant) {
          const varScore = st.discom_score_variant !== undefined && st.discom_score_variant !== null ? st.discom_score_variant : 'N/A';
          const varGradeScore = st.discom_score_variant_grade_based !== undefined && st.discom_score_variant_grade_based !== null ? st.discom_score_variant_grade_based : 'N/A';
          const isAvgNumeric = typeof st.avg_discom_score === 'number';
          const avgScoreHtml = isAvgNumeric ? `<div style="margin-top:3px;"><strong>Average of private DISCOMs:</strong> ${st.avg_discom_score.toFixed(2)} / 100</div>` : '';

          contentHtml = `
            <div style="margin-top:5px; font-size:11px; line-height:1.4;">
              <div style="color:#0284c7; font-weight:700;">Private-DISCOM Variant</div>
              <div style="font-size:10px; color:#64748b; margin-top:2px;">No state-owned DISCOM operates in this state [PFC 14th]</div>
              <div style="margin-top:4px; font-size:11px;">
                Variant Score: <strong>${varScore}</strong> (score-based) / <strong>${varGradeScore}</strong> (grade-based)
              </div>
              ${avgScoreHtml}
              <div style="font-size:9.5px; color:#475569; margin-top:4px; max-width:240px; word-break:break-word;">
                <em>Private Utilities:</em> ${otherDiscoms}
              </div>
              <div style="font-size:9px; color:#64748b; margin-top:4px; line-height:1.3; border-top:1px dashed #e2e8f0; padding-top:3px;">
                * Grade override due to ACS-ARR Gap; # Grade override due to regulatory asset disincentive [S: PFC 14th, pp. 31 and 33]
              </div>
            </div>
          `;
        } else if (score !== 'NOT AVAILABLE' && score !== null && score !== undefined) {
          contentHtml = `
            <div style="margin-top:5px; font-size:11px; line-height:1.4;">
              <div>DISCOM Score: <strong style="color:#0e7490; font-size:12px;">Band ${score} of 5</strong></div>
              <div>State-owned DISCOM Mean: <strong>${avgScore} / 100</strong> [S: PFC 14th]</div>
              <div style="margin-top:3px; font-size:10px; color:#64748b; max-width:230px;">
                <em>Evaluated:</em> ${discomsEvaluated}
              </div>
            </div>
          `;
        } else {
          contentHtml = `
            <div style="margin-top:5px; font-size:11px; color:#64748b; line-height:1.4;">
              <div>DISCOM Rating: <strong>Not Available</strong></div>
              <div style="font-size:10px;">No state-owned DISCOM evaluated in PFC 14th Integrated Rating</div>
            </div>
          `;
        }
      } else if (this.activeOption === 5) {
        // Option 5: Planned data centre load as % of state peak
        const isDcState = (st.data_centre_state === 'Yes' || (typeof st.dc_facility_count === 'number' && st.dc_facility_count > 0));
        const isIt = (this.activeOption5Basis === 'it');
        const peak = typeof st.peak_demand_MW === 'number' ? st.peak_demand_MW.toLocaleString() : 'N/A';

        if (!isDcState) {
          contentHtml = `
            <div style="margin-top:5px; font-size:11px; color:#64748b; line-height:1.4;">
              <div>Planned DC Load: <strong>Not applicable</strong></div>
              <div style="font-size:10px;">Non-data-centre state (0 data centre facilities)</div>
              <div style="margin-top:3px;">State Peak Demand: <strong>${peak} MW</strong></div>
            </div>
          `;
        } else {
          const bCount = isIt ? parseInt(st.dc_facility_count_it_basis, 10) : parseInt(st.dc_facility_count_facility_basis, 10);
          const totalCampuses = st.dc_campus_count !== undefined && st.dc_campus_count !== null ? st.dc_campus_count : st.dc_facility_count;
          const nestedCount = st.dc_nested_subphase_count !== undefined && st.dc_nested_subphase_count !== null ? st.dc_nested_subphase_count : 0;
          const itBasisCount = st.dc_facility_count_it_basis !== undefined ? st.dc_facility_count_it_basis : 'N/A';
          const facBasisCount = st.dc_facility_count_facility_basis !== undefined ? st.dc_facility_count_facility_basis : 'N/A';

          let loadMetricHtml = '';

          if (bCount === 0) {
            loadMetricHtml = `
              <div style="padding:4px 6px; background:#f1f5f9; border-radius:3px; color:#64748b; font-size:10.5px; font-weight:600;">
                No records on ${isIt ? 'IT-load' : 'facility-load'} basis
              </div>
            `;
          } else {
            const plannedMwVal = isIt ? st.dc_planned_it_mw : st.dc_planned_facility_mw_net;
            const rawPct = isIt ? st.dc_planned_it_pct_of_state_peak : st.dc_planned_facility_net_pct_of_state_peak;
            const pctVal = typeof rawPct === 'number' ? rawPct : parseFloat(rawPct);
            // Formatting rule: percentages below 1% with 3 decimals as stored (never 0.00% when planned MW > 0); >= 1% with 1 decimal
            let pctStr = 'N/A';
            if (!isNaN(pctVal)) {
              if (pctVal < 1.0) {
                if (plannedMwVal > 0 && pctVal < 0.0005) {
                  pctStr = '<0.001%';
                } else {
                  pctStr = `${pctVal.toFixed(3)}%`;
                }
              } else {
                pctStr = `${pctVal.toFixed(1)}%`;
              }
            }

            let zeroMwLine = '';
            if (typeof plannedMwVal === 'number' && plannedMwVal === 0) {
              zeroMwLine = `<div style="color:#6b21a8; font-size:10px; font-weight:600; margin-top:2px;">records on this basis report 0 planned MW</div>`;
            }

            let plannedMwDisplay = '';
            if (isIt) {
              plannedMwDisplay = `<div>Planned IT Load: <strong>${typeof plannedMwVal === 'number' ? plannedMwVal.toLocaleString() : plannedMwVal} MW</strong></div>`;
            } else {
              if (resolvedState === 'Andhra Pradesh') {
                const grossMw = typeof st.dc_planned_facility_gross_mw === 'number' ? st.dc_planned_facility_gross_mw.toLocaleString() : st.dc_planned_facility_gross_mw;
                const grossRawPct = st.dc_planned_facility_gross_pct_of_state_peak;
                const grossVal = typeof grossRawPct === 'number' ? grossRawPct : parseFloat(grossRawPct);
                const grossPct = !isNaN(grossVal) ? (grossVal < 1.0 ? `${grossVal.toFixed(3)}%` : `${grossVal.toFixed(1)}%`) : `${grossRawPct}%`;
                plannedMwDisplay = `
                  <div>Planned Facility Load: <strong>4,872.0 MW net (${pctStr} of peak) | ${grossMw} MW gross (${grossPct} of peak)</strong></div>
                `;
              } else {
                plannedMwDisplay = `<div>Planned Facility Load (net): <strong>${typeof plannedMwVal === 'number' ? plannedMwVal.toLocaleString() : plannedMwVal} MW</strong></div>`;
              }
            }

            loadMetricHtml = `
              <div style="font-size:12px; color:#581c87; font-weight:700;">
                Planned Load: ${pctStr} of state peak
              </div>
              <div style="margin-top:2px;">
                ${plannedMwDisplay}
              </div>
              ${zeroMwLine}
            `;
          }

          contentHtml = `
            <div style="margin-top:5px; font-size:11px; line-height:1.4;">
              ${loadMetricHtml}
              <div style="margin-top:3px;">State Peak Demand: <strong>${peak} MW</strong> <span style="font-size:9.5px; color:#64748b;">(2025-26 actual)</span></div>
              <div style="margin-top:5px; padding-top:4px; border-top:1px dashed #e2e8f0; font-size:10px; color:#475569;">
                <div>Sites reporting IT-load basis: <strong>${itBasisCount}</strong></div>
                <div>Sites reporting Facility-load basis: <strong>${facBasisCount}</strong></div>
                <div>Total campuses: <strong>${totalCampuses}</strong></div>
                <div>Nested sub-phases: <strong>${nestedCount}</strong></div>
              </div>
            </div>
          `;
        }
      }

      return `
        <div style="font-family:'Inter', sans-serif; min-width:210px; max-width:280px;">
          <div style="display:flex; justify-content:space-between; align-items:baseline;">
            <strong style="font-size:13px; font-family:'Bricolage Grotesque', sans-serif;">${districtName}</strong>
            <span class="state-data-badge">State-level data</span>
          </div>
          <div style="font-size:11px; color:#64748b;">${rawState}</div>
          ${contentHtml}
          ${localizedPrivateAlert}
          ${dcBadge}
        </div>
      `;
    },

    // Compute data centre facility counts for each category of the active Energy option
    getCategoryCounts: function () {
      const list = (window.MapView && window.MapView.getFilteredFacilities)
        ? window.MapView.getFilteredFacilities()
        : (window.MapView && window.MapView.facilitiesData) || [];

      const opt = this.activeOption;
      if (opt === 1) {
        const c = { b5: 0, b4: 0, b3: 0, b2: 0, b1: 0, na: 0 };
        list.forEach(dc => {
          const resolved = this.resolveStateName(dc.state);
          const st = this.getStateRecord(dc.state);
          if (EXCLUDED_ENTITIES.includes(resolved) || !st || typeof st.peak_demand_MW !== 'number') c.na++;
          else if (st.peak_demand_MW < 2000) c.b1++;
          else if (st.peak_demand_MW < 6000) c.b2++;
          else if (st.peak_demand_MW < 15000) c.b3++;
          else if (st.peak_demand_MW < 25000) c.b4++;
          else c.b5++;
        });
        return c;
      }
      if (opt === 2) {
        const c = { s1: 0, s2: 0, s3: 0, s4: 0, s5: 0, na: 0 };
        list.forEach(dc => {
          const resolved = this.resolveStateName(dc.state);
          const st = this.getStateRecord(dc.state);
          if (EXCLUDED_ENTITIES.includes(resolved) || !st) c.na++;
          else if (st.supply_score >= 1 && st.supply_score <= 5) c[`s${st.supply_score}`]++;
          else c.na++;
        });
        return c;
      }
      if (opt === 3) {
        const c = { s1: 0, s2: 0, s3: 0, s4: 0, s5: 0, na: 0 };
        list.forEach(dc => {
          const resolved = this.resolveStateName(dc.state);
          const st = this.getStateRecord(dc.state);
          if (EXCLUDED_ENTITIES.includes(resolved) || !st) c.na++;
          else {
            const sc = st.supply_score_total_nameplate;
            if (sc >= 1 && sc <= 5) c[`s${sc}`]++;
            else c.na++;
          }
        });
        return c;
      }
      if (opt === 4) {
        const c = { s1: 0, s2: 0, s3: 0, s4: 0, s5: 0, priv: 0, no_score: 0, na: 0 };
        list.forEach(dc => {
          const resolved = this.resolveStateName(dc.state);
          const st = this.getStateRecord(dc.state);
          if (EXCLUDED_ENTITIES.includes(resolved) || !st) c.na++;
          else if (resolved === 'Delhi' || resolved === 'Odisha') c.priv++;
          else if (st.discom_score >= 1 && st.discom_score <= 5) c[`s${st.discom_score}`]++;
          else c.no_score++;
        });
        return c;
      }
      // Option 5
      const c = { p1: 0, p2: 0, p3: 0, p4: 0, p5: 0, no_rec: 0, na: 0 };
      const isIt = (this.activeOption5Basis === 'it');
      list.forEach(dc => {
        const resolved = this.resolveStateName(dc.state);
        const st = this.getStateRecord(dc.state);
        const isDcState = st && (st.data_centre_state === 'Yes' || (typeof st.dc_facility_count === 'number' && st.dc_facility_count > 0));
        if (EXCLUDED_ENTITIES.includes(resolved) || !st || !isDcState) {
          c.na++;
          return;
        }
        const bCount = isIt ? parseInt(st.dc_facility_count_it_basis, 10) : parseInt(st.dc_facility_count_facility_basis, 10);
        if (bCount === 0) {
          c.no_rec++;
          return;
        }
        const plannedMw = isIt ? st.dc_planned_it_mw : st.dc_planned_facility_mw_net;
        if (typeof plannedMw === 'number' && plannedMw === 0) {
          c.p1++;
          return;
        }
        const rawPct = isIt ? st.dc_planned_it_pct_of_state_peak : st.dc_planned_facility_net_pct_of_state_peak;
        const pct = typeof rawPct === 'number' ? rawPct : parseFloat(rawPct);
        if (isNaN(pct) || pct < 1.0) c.p1++;
        else if (pct < 3.0) c.p2++;
        else if (pct < 10.0) c.p3++;
        else if (pct < 20.0) c.p4++;
        else c.p5++;
      });
      return c;
    },

    // Format DC count badge HTML respecting global showCategoryCounts toggle
    formatCountBadge: function (n, extraLabel) {
      const show = !window.MapView || window.MapView.showCategoryCounts !== false;
      const cls = ['legend-dc-badge'];
      if (n === 0) cls.push('is-zero');
      if (!show) cls.push('is-hidden');
      const txt = extraLabel ? `${n} ${extraLabel}` : `${n} ${n === 1 ? 'DC' : 'DCs'}`;
      return `<span class="${cls.join(' ')}">${txt}</span>`;
    },

    // Render Dynamic Legend for Energy View
    renderEnergyLegend: function () {
      // FIX Issue 1: ensure the right-side container exists (created once, persists)
      let legendContainer = document.getElementById('energy-legend-container');
      if (!legendContainer) {
        legendContainer = document.createElement('div');
        legendContainer.id = 'energy-legend-container';
        // Insert into the map-view section so absolute positioning is relative to the map
        const mapSection = document.getElementById('map-view') ||
                           document.querySelector('.map-section') ||
                           document.querySelector('section.map-view') ||
                           document.body;
        mapSection.appendChild(legendContainer);
      }
      // Hide by default; setMode(true) will show it
      if (!this.isEnergyActive) {
        legendContainer.style.display = 'none';
      }

      let legendCard = document.getElementById('energy-legend-card');
      if (!legendCard) {
        legendCard = document.createElement('div');
        legendCard.id = 'energy-legend-card';
        legendCard.className = 'legend-card energy-legend';
        // Place card inside the right-side container, NOT inside .map-floating-legends
        legendContainer.appendChild(legendCard);
      }

      if (!this.isEnergyActive) {
        legendCard.style.display = 'none';
        return;
      }
      legendCard.style.display = 'block';

      const counts = this.getCategoryCounts();
      const showCounts = !window.MapView || window.MapView.showCategoryCounts !== false;
      const countBarHtml = `
        <div class="legend-count-bar">
          <span>Data centre count by band</span>
          <button type="button" class="legend-count-toggle ${showCounts ? 'active' : ''}" data-count-toggle="energy" aria-pressed="${showCounts ? 'true' : 'false'}">DC counts: ${showCounts ? 'ON' : 'OFF'}</button>
        </div>
      `;

      let legendBodyHtml = '';

      if (this.activeOption === 1) {
        // Option 1 Legend: Energy Demand (MW)
        legendBodyHtml = `
          <div class="legend-title">
            <div style="display:flex; align-items:center; gap:6px;">
              <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#1d4ed8;"></span>
              <span>Energy Demand (Peak MW)</span>
            </div>
            <span class="state-data-badge">State-level data</span>
          </div>
          <div class="legend-body">
            <div class="legend-subtitle">State peak electrical load, Apr 2025 to Feb 2026 (CEA)</div>
            <p class="legend-caption-text">Instantaneous peak power demand recorded across transmission grids.</p>
            ${countBarHtml}
            <div class="legend-scale-energy">
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#1e1b4b;"></span><span>&gt; 25,000 MW</span>${this.formatCountBadge(counts.b5)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#1d4ed8;"></span><span>15,000 &ndash; 25,000 MW</span>${this.formatCountBadge(counts.b4)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#3b82f6;"></span><span>6,000 &ndash; 15,000 MW</span>${this.formatCountBadge(counts.b3)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#93c5fd;"></span><span>2,000 &ndash; 6,000 MW</span>${this.formatCountBadge(counts.b2)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#dbeafe;"></span><span>&lt; 2,000 MW</span>${this.formatCountBadge(counts.b1)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#cbd5e1;"></span><span>No data / Excluded</span>${this.formatCountBadge(counts.na)}</div>
            </div>

            <div class="legend-caveat-note">Display classes only; no values altered [I].</div>
            <div class="legend-source-text">Source: Central Electricity Authority (CEA) Executive Summary, Feb 2026, p. 39 [S].</div>

            <details class="how-to-read-box">
              <summary>How to read this &amp; caveats</summary>
              <div class="how-to-read-content">
                State-level aggregate only. Colors apply uniformly across all districts within each state. Does not represent district-level substations or local feeder headroom.
              </div>
            </details>
            <div class="legend-audit-note" style="margin-top:6px; font-size:9.5px; color:#64748b; border-top:1px dotted #cbd5e1; padding-top:4px;">
              State reconciliation misses: <strong>${this.unmatchedStates.size === 0 ? 'None (0 / 643)' : Array.from(this.unmatchedStates).join(', ')}</strong>
            </div>
          </div>
        `;
      } else if (this.activeOption === 2) {
        // Option 2 Legend: Demand vs Firm Capacity (Headroom)
        legendBodyHtml = `
          <div class="legend-title">
            <div style="display:flex; align-items:center; gap:6px;">
              <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#6366f1;"></span>
              <span>Firm Headroom (Supply Score)</span>
            </div>
            <span class="state-data-badge">State-level data</span>
          </div>
          <div class="legend-body">
            <div class="legend-subtitle">Firm capacity minus peak demand as % of peak (CEA Feb 2026)</div>
            <p class="legend-caption-text">Tests if thermal, hydro, and nuclear firm supply can meet peak demand without intermittent renewables.</p>
            ${countBarHtml}
            <div class="legend-scale-energy">
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#e0e7ff;"></span><span>Band 1 (&ge; +10%)</span>${this.formatCountBadge(counts.s1)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#a5b4fc;"></span><span>Band 2 (+3% to +10%)</span>${this.formatCountBadge(counts.s2)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#818cf8;"></span><span>Band 3 (&minus;3% to +3%)</span>${this.formatCountBadge(counts.s3)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#6366f1;"></span><span>Band 4 (&minus;10% to &minus;3%)</span>${this.formatCountBadge(counts.s4)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#3730a3;"></span><span>Band 5 (&lt; &minus;10%)</span>${this.formatCountBadge(counts.s5)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#cbd5e1;"></span><span>No data / Excluded</span>${this.formatCountBadge(counts.na)}</div>
            </div>

            <div class="legend-caveat-note">Score bands are researcher-defined [I], not an official standard.</div>
            <div class="legend-source-text">Source: CEA Executive Summary, Feb 2026 (pp. 21-26, 39) [S]. As-of: 28 Feb 2026.</div>

            <details class="how-to-read-box">
              <summary>How to read this &amp; caveats</summary>
              <div class="how-to-read-content">
                Firm capacity excludes wind, solar, and biomass. Peak met is instantaneous peak power (MW), not energy (MU/GWh). For data-centre states, sensitivity scores evaluate headroom if the highest seasonal peak load is used instead.
              </div>
            </details>
            <div class="legend-audit-note" style="margin-top:6px; font-size:9.5px; color:#64748b; border-top:1px dotted #cbd5e1; padding-top:4px;">
              State reconciliation misses: <strong>${this.unmatchedStates.size === 0 ? 'None (0 / 643)' : Array.from(this.unmatchedStates).join(', ')}</strong>
            </div>
          </div>
        `;
      } else if (this.activeOption === 3) {
        // Option 3 Legend: Demand vs Total Capacity incl. Renewables (Nameplate)
        legendBodyHtml = `
          <div class="legend-title">
            <div style="display:flex; align-items:center; gap:6px;">
              <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#b45309;"></span>
              <span>Demand vs Total Capacity incl. Renewables (Nameplate)</span>
            </div>
            <span class="state-data-badge">State-level data</span>
          </div>
          <div class="legend-body">
            <div class="legend-subtitle">Total installed capacity minus peak demand as % of peak (CEA Feb 2026)</div>
            <p class="legend-caption-text">Instantaneous peak demand compared against total nameplate installed capacity including variable renewables (wind, solar, and biomass).</p>
            ${countBarHtml}
            <div class="legend-scale-energy">
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#fef3c7;"></span><span>Headroom &ge; +10%</span>${this.formatCountBadge(counts.s1)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#fcd34d;"></span><span>+3% to +10%</span>${this.formatCountBadge(counts.s2)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#f59e0b;"></span><span>&minus;3% to +3%</span>${this.formatCountBadge(counts.s3)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#b45309;"></span><span>&minus;10% to &minus;3%</span>${this.formatCountBadge(counts.s4)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#78350f;"></span><span>&lt; &minus;10%</span>${this.formatCountBadge(counts.s5)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#cbd5e1;"></span><span>Excluded (DVC, A&amp;N, Lakshadweep)</span>${this.formatCountBadge(counts.na)}</div>
            </div>

            <div class="legend-caveat-note">Upper bound: nameplate capacity incl. wind, solar and biomass; not firm supply [I]</div>
            <div class="legend-source-text">Source: Central Electricity Authority (CEA) Executive Summary, Feb 2026 (pp. 21-26, 39) [S]. As-of: 28 Feb 2026.</div>

            <details class="how-to-read-box">
              <summary>How to read this &amp; caveats</summary>
              <div class="how-to-read-content">
                Upper bound: nameplate installed capacity incl. wind, solar and biomass; not firm supply [I]. Excludes DVC, Andaman &amp; Nicobar, and Lakshadweep. Score bands are researcher-defined [I], not an official standard.
              </div>
            </details>
            <div class="legend-audit-note" style="margin-top:6px; font-size:9.5px; color:#64748b; border-top:1px dotted #cbd5e1; padding-top:4px;">
              State reconciliation misses: <strong>${this.unmatchedStates.size === 0 ? 'None (0 / 643)' : Array.from(this.unmatchedStates).join(', ')}</strong>
            </div>
          </div>
        `;
      } else if (this.activeOption === 4) {
        // Option 4 Legend: DISCOM Ratings (PFC 14th)
        legendBodyHtml = `
          <div class="legend-title">
            <div style="display:flex; align-items:center; gap:6px;">
              <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#06b6d4;"></span>
              <span>DISCOM Delivery Ratings</span>
            </div>
            <span class="state-data-badge">State-level data</span>
          </div>
          <div class="legend-body">
            <div class="legend-subtitle">PFC 14th Integrated Rating of Power Distribution Utilities (FY25)</div>
            <p class="legend-caption-text">Mean financial and operational score of state-owned electricity distribution companies.</p>
            ${countBarHtml}
            <div class="legend-scale-energy">
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#cffafe;"></span><span>Score 1 (&ge; 85)</span>${this.formatCountBadge(counts.s1)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#67e8f9;"></span><span>Score 2 (65 &ndash; 85)</span>${this.formatCountBadge(counts.s2)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#06b6d4;"></span><span>Score 3 (50 &ndash; 65)</span>${this.formatCountBadge(counts.s3)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#0e7490;"></span><span>Score 4 (35 &ndash; 50)</span>${this.formatCountBadge(counts.s4)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#164e63;"></span><span>Score 5 (&lt; 35)</span>${this.formatCountBadge(counts.s5)}</div>
              <div class="energy-legend-item"><span class="energy-swatch swatch-hatched"></span><span>Private-DISCOM variant (not state-owned)</span>${this.formatCountBadge(counts.priv)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#cbd5e1;"></span><span>No state-owned DISCOM score (9 non-DC states)</span>${this.formatCountBadge(counts.no_score)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#94a3b8;"></span><span>Not applicable / excluded (A&amp;N, Lakshadweep, DVC)</span>${this.formatCountBadge(counts.na)}</div>
            </div>

            <div class="legend-source-text">Source: Power Finance Corporation (PFC) 14th Integrated Rating, FY2024-25 [S].</div>

            <details class="how-to-read-box">
              <summary>How to read this &amp; caveats</summary>
              <div class="how-to-read-content">
                <strong>Private DISCOMs:</strong> Delhi and Odisha have no state-owned DISCOMs; their scores represent private distribution utilities (hatched pattern).<br>
                <strong>Urban District Caveat:</strong> Mumbai Suburban and Gautam Buddha Nagar are served by A+ private utilities (AEML 99.75, NPCL 96.18 [S]); the state-level score overstates delivery risk in these districts.<br>
                <div style="margin-top:4px; font-size:9.5px; color:#64748b; border-top:1px dashed #cbd5e1; padding-top:3px;">
                  * Grade override due to ACS-ARR Gap; # Grade override due to regulatory asset disincentive [S: PFC 14th, pp. 31 and 33]
                </div>
              </div>
            </details>
            <div class="legend-audit-note" style="margin-top:6px; font-size:9.5px; color:#64748b; border-top:1px dotted #cbd5e1; padding-top:4px;">
              State reconciliation misses: <strong>${this.unmatchedStates.size === 0 ? 'None (0 / 643)' : Array.from(this.unmatchedStates).join(', ')}</strong>
            </div>
          </div>
        `;
      } else if (this.activeOption === 5) {
        // Option 5 Legend: Planned Data Centre Load as % of State Peak
        const isIt = (this.activeOption5Basis === 'it');
        const subtitleText = isIt
          ? 'Planned IT load (MW) as % of CEA 2025-26 state peak demand'
          : 'Planned facility load net (MW) as % of CEA 2025-26 state peak demand';

        legendBodyHtml = `
          <div class="legend-title">
            <div style="display:flex; align-items:center; gap:6px;">
              <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#7e22ce;"></span>
              <span>Planned DC Load as % of Peak</span>
            </div>
            <span class="state-data-badge">State-level data</span>
          </div>
          <div class="legend-body">
            <div class="legend-subtitle">${subtitleText}</div>
            <p class="legend-caption-text">Ratio of announced/planned data centre capacity to 2025-26 instantaneous peak electrical demand.</p>
            ${countBarHtml}
            <div class="legend-scale-energy">
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#f3e8ff;"></span><span>&lt; 1.0%</span>${this.formatCountBadge(counts.p1)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#d8b4fe;"></span><span>1.0% &ndash; 3.0%</span>${this.formatCountBadge(counts.p2)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#a855f7;"></span><span>3.0% &ndash; 10.0%</span>${this.formatCountBadge(counts.p3)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#7e22ce;"></span><span>10.0% &ndash; 20.0%</span>${this.formatCountBadge(counts.p4)}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#3b0764;"></span><span>&gt; 20.0%</span>${this.formatCountBadge(counts.p5)}</div>
              <div class="energy-legend-item"><span class="energy-swatch swatch-no-records-hatched"></span><span>No records on this basis</span>${this.formatCountBadge(counts.no_rec, counts.no_rec > 0 ? 'DCs (other basis)' : 'DCs')}</div>
              <div class="energy-legend-item"><span class="energy-swatch" style="background:#cbd5e1;"></span><span>Not applicable</span>${this.formatCountBadge(counts.na)}</div>
            </div>

            <div class="legend-caveat-note">Planned includes announced projects; peak is 2025-26 actual; IT load is not grid draw; each site reports one basis, so neither view covers all sites; state-level only; ratio is an inference [I]. No city-peak ratios.</div>
            <div class="legend-source-text">Display classes only; no values altered [I]. Source: DC inventory v1.2 &amp; CEA Executive Summary, Feb 2026 [S].</div>

            <details class="how-to-read-box">
              <summary>How to read this &amp; caveats</summary>
              <div class="how-to-read-content">
                Planned load comprises announced and under-construction data centre projects. Each campus reports on either IT-load basis or facility-load basis, so neither view encompasses all sites. Data centre capacity represents connected or contracted nameplate, while peak demand is state transmission peak (Apr 2025 &ndash; Feb 2026).
              </div>
            </details>
            <div class="legend-audit-note" style="margin-top:6px; font-size:9.5px; color:#64748b; border-top:1px dotted #cbd5e1; padding-top:4px;">
              State reconciliation misses: <strong>${this.unmatchedStates.size === 0 ? 'None (0 / 643)' : Array.from(this.unmatchedStates).join(', ')}</strong>
            </div>
          </div>
        `;
      }

      legendCard.innerHTML = legendBodyHtml;

      const energyCountToggle = legendCard.querySelector('[data-count-toggle="energy"]');
      if (energyCountToggle) {
        energyCountToggle.addEventListener('click', (e) => {
          e.stopPropagation();
          if (window.MapView && window.MapView.toggleCategoryCounts) {
            window.MapView.toggleCategoryCounts();
          }
        });
      }
    }
  };

  window.EnergyLayer = EnergyLayer;
})(window);
