/* ==========================================================================
   한잔 셈 — 카페 원가계산기 app.js
   순수 브라우저 계산 · 외부 요청 없음 · 입력값과 저장 메뉴는 localStorage(cc_)에만 저장
   ========================================================================== */
(function () {
  'use strict';

  var CFG = window.CAFE_COST_CONFIG || {};

  /* 기준 (2026-12-31 확인)
     · 2027년 최저임금: 시간급 10,700원 · 월 환산 2,236,300원(월 209시간 기준)
       고용노동부 고시 제2026-60호(2026-08-05), 2027-01-01 ~ 2027-12-31 적용
     · 부가세율 10% (일반 안내용)
     · 로스율 기본값 5%는 시작점 제안값 */
  var POLICY = {
    verified: '2026-12-31',
    minWage2027: 10700,
    minWageMonthly2027: 2236300,
    minWageMonthlyHours: 209,
    minWageNotice: '고용노동부 고시 제2026-60호',
    minWagePeriod: '2027-01-01 ~ 2027-12-31',
    vatRate: 0.10,
    maxIngredients: 8,
    maxSavedMenus: 10,
    rounding: '금액 원 단위 반올림 · 비율 소수 첫째 자리 · 목표 판매가 100원 올림 · 손익분기 잔 수 올림'
  };

  var KEYS = {
    inputs: 'cc_inputs_v1',
    menus: 'cc_menus_v1'
  };

  var UNIT_ORDER = ['g', 'kg', 'ml', 'L', '개'];
  var UNITS = {
    g: { base: 'mass', factor: 1 },
    kg: { base: 'mass', factor: 1000 },
    ml: { base: 'vol', factor: 1 },
    L: { base: 'vol', factor: 1000 },
    '개': { base: 'count', factor: 1 }
  };

  var DEFAULTS = {
    menuName: '아메리카노',
    price: 3500,
    targetMarginPct: 60,
    ingredients: [
      { name: '원두', buyPrice: 25000, buyQty: 1000, buyUnit: 'g', useQty: 18, useUnit: 'g' },
      { name: '우유', buyPrice: 3000, buyQty: 1000, buyUnit: 'ml', useQty: 0, useUnit: 'ml' },
      { name: '시럽', buyPrice: 12000, buyQty: 1000, buyUnit: 'ml', useQty: 0, useUnit: 'ml' }
    ],
    lossPct: 5,
    packCost: 250,
    wage: 10700,
    minutes: 3,
    monthlyFixed: 1650000,
    feePct: 0,
    dailyCups: 80,
    daysPerMonth: 26
  };

  /* ---------- 도우미 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function parseNum(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/,/g, '').trim();
    if (s === '') return null;
    var n = parseFloat(s);
    return isFinite(n) ? n : null;
  }
  function num(v) { var n = parseNum(v); return n === null ? 0 : n; }
  function clamp(n, min, max) { if (n < min) return min; if (n > max) return max; return n; }
  function round1(n) { var r = Math.round(n * 10) / 10; return r === 0 ? 0 : r; }
  function fmtInt(n) { return Math.round(n).toLocaleString('ko-KR'); }
  function fmtWon(n) { var v = Math.round(n); if (v === 0) v = 0; return v.toLocaleString('ko-KR') + '원'; }
  function fmtWonExact(n) {
    /* 원 단위 미만은 소수 둘째 자리까지 그대로 보여 주는 보조 표기 (예: 461.25원, 722.5원) */
    var v = Math.round(n * 100) / 100;
    if (v === 0) v = 0;
    return v.toLocaleString('ko-KR', { maximumFractionDigits: 2, minimumFractionDigits: 0 }) + '원';
  }
  function fmtPct1(n) { var v = round1(n); return v.toFixed(1) + '%'; }
  function fmtPctTrim(n) { var v = round1(n); return v.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '%'; }
  function fmtNumTrim(n) { var v = round1(n); return v.toLocaleString('ko-KR', { maximumFractionDigits: 2 }); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------- 입력 정규화 ---------- */
  function nonNegOrNull(v) {
    var n = parseNum(v);
    if (n === null) return null;
    return Math.max(0, n);
  }
  function scalar(v, min, max, fallback) {
    var n = parseNum(v);
    if (n === null) return fallback;
    return clamp(n, min, max);
  }
  function normalizeRow(r) {
    r = r || {};
    return {
      name: typeof r.name === 'string' ? r.name.slice(0, 20) : '',
      buyPrice: nonNegOrNull(r.buyPrice),
      buyQty: nonNegOrNull(r.buyQty),
      buyUnit: UNIT_ORDER.indexOf(r.buyUnit) >= 0 ? r.buyUnit : 'g',
      useQty: nonNegOrNull(r.useQty),
      useUnit: UNIT_ORDER.indexOf(r.useUnit) >= 0 ? r.useUnit : 'g'
    };
  }
  function normalizeInputs(raw) {
    var d = clone(DEFAULTS);
    if (!raw || typeof raw !== 'object') return d;
    var out = {
      menuName: typeof raw.menuName === 'string' ? raw.menuName.slice(0, 30) : d.menuName,
      price: scalar(raw.price, 0, 10000000, d.price),
      targetMarginPct: scalar(raw.targetMarginPct, 0, 99, d.targetMarginPct),
      ingredients: Array.isArray(raw.ingredients) ? raw.ingredients.slice(0, POLICY.maxIngredients).map(normalizeRow) : d.ingredients,
      lossPct: scalar(raw.lossPct, 0, 100, d.lossPct),
      packCost: scalar(raw.packCost, 0, 10000000, d.packCost),
      wage: scalar(raw.wage, 0, 1000000, d.wage),
      minutes: scalar(raw.minutes, 0, 120, d.minutes),
      monthlyFixed: scalar(raw.monthlyFixed, 0, 1000000000, d.monthlyFixed),
      feePct: scalar(raw.feePct, 0, 100, d.feePct),
      dailyCups: scalar(raw.dailyCups, 0, 100000, d.dailyCups),
      daysPerMonth: scalar(raw.daysPerMonth, 0, 31, d.daysPerMonth)
    };
    return out;
  }

  /* ---------- 계산식 ---------- */
  /* 재료 한 줄: 구매 가격 × (1잔 사용량 ÷ 구매량), 단위가 다르면 kg→g(×1000), L→ml(×1000) 환산 */
  function computeRow(r) {
    r = r || {};
    var bu = UNITS[r.buyUnit] || UNITS.g;
    var uu = UNITS[r.useUnit] || UNITS.g;
    var buyPrice = num(r.buyPrice);
    var buyQty = num(r.buyQty);
    var useQty = num(r.useQty);
    var out = { cost: 0, valid: true, error: '' };
    if (bu.base !== uu.base) {
      out.valid = false;
      out.error = '구매 단위와 사용 단위의 종류가 달라요(무게 g·kg / 부피 ml·L / 개).';
      return out;
    }
    if (buyQty <= 0) {
      if (buyPrice > 0 || useQty > 0) {
        out.valid = false;
        out.error = '구매량을 0보다 크게 넣어 주세요.';
      }
      return out;
    }
    var cost = buyPrice * (useQty * uu.factor) / (buyQty * bu.factor);
    if (!isFinite(cost) || cost < 0) {
      out.valid = false;
      out.error = '값을 확인해 주세요.';
      return out;
    }
    out.cost = cost;
    return out;
  }

  function compute(inp, rowResults) {
    var rows = rowResults || (inp.ingredients || []).map(computeRow);
    var rawIngredientSum = 0;
    var invalidRows = 0;
    rows.forEach(function (r) {
      rawIngredientSum += r.cost;
      if (!r.valid) invalidRows++;
    });

    var lossPct = clamp(num(inp.lossPct), 0, 100);
    var ingCost = rawIngredientSum * (1 + lossPct / 100);

    var pack = Math.max(0, num(inp.packCost));
    var wage = Math.max(0, num(inp.wage));
    var minutes = Math.max(0, num(inp.minutes));
    var labor = wage * minutes / 60;

    var dailyCups = Math.max(0, num(inp.dailyCups));
    var days = Math.max(0, num(inp.daysPerMonth));
    var monthlyCups = dailyCups * days;
    var monthlyFixed = Math.max(0, num(inp.monthlyFixed));
    var fixedPerCup = monthlyCups > 0 ? monthlyFixed / monthlyCups : 0;

    var price = Math.max(0, num(inp.price));
    var feePct = clamp(num(inp.feePct), 0, 100);
    var feeRate = feePct / 100;
    var fee = price * feeRate;

    var totalCost = ingCost + pack + labor + fixedPerCup + fee;
    var margin = price - totalCost;
    var marginRate = price > 0 ? margin / price * 100 : 0;
    var costRate = price > 0 ? totalCost / price * 100 : 0;

    /* 목표 마진 달성 판매가: (수수료 제외 원가) ÷ (1 − 목표 마진율 − 수수료율), 100원 단위 올림 */
    var targetPct = clamp(num(inp.targetMarginPct), 0, 99);
    var baseCost = ingCost + pack + labor + fixedPerCup;
    var denom = 1 - targetPct / 100 - feeRate;
    var targetFeasible = denom > 1e-9;
    var targetPriceRaw = targetFeasible ? baseCost / denom : null;
    var targetPrice = (targetFeasible && isFinite(targetPriceRaw)) ? Math.ceil(targetPriceRaw / 100 - 1e-9) * 100 : null;
    var targetActualMarginRate = (targetPrice !== null && targetPrice > 0)
      ? (targetPrice - (baseCost + targetPrice * feeRate)) / targetPrice * 100
      : null;

    /* 손익분기: 월 고정비 ÷ (판매가 − 변동원가), 변동원가 = 원재료 + 부자재 + 수수료 */
    var varcost = ingCost + pack + fee;
    var contribution = price - varcost;
    var lossPerCup = contribution <= 0 ? -contribution : 0;
    var bepCups = null;
    var bepPerDay = null;
    if (contribution > 0) {
      bepCups = monthlyFixed > 0 ? Math.ceil(monthlyFixed / contribution - 1e-9) : 0;
      if (bepCups > 0 && days > 0) bepPerDay = Math.ceil(bepCups / days - 1e-9);
      else if (bepCups === 0) bepPerDay = 0;
    }

    var components = [
      { key: 'ing', name: '원재료', color: '#B9773B', value: ingCost },
      { key: 'pack', name: '부자재', color: '#E0B077', value: pack },
      { key: 'labor', name: '인건비', color: '#9DB89A', value: labor },
      { key: 'fixed', name: '고정비', color: '#C79A90', value: fixedPerCup },
      { key: 'fee', name: '수수료', color: '#A594B0', value: fee }
    ];
    components.forEach(function (c) { c.share = totalCost > 0 ? c.value / totalCost * 100 : 0; });

    return {
      rows: rows,
      rawIngredientSum: rawIngredientSum,
      invalidRows: invalidRows,
      lossPct: lossPct,
      ingCost: ingCost,
      pack: pack,
      wage: wage,
      minutes: minutes,
      labor: labor,
      dailyCups: dailyCups,
      days: days,
      monthlyCups: monthlyCups,
      monthlyFixed: monthlyFixed,
      fixedPerCup: fixedPerCup,
      price: price,
      feePct: feePct,
      fee: fee,
      totalCost: totalCost,
      margin: margin,
      marginRate: marginRate,
      costRate: costRate,
      targetPct: targetPct,
      baseCost: baseCost,
      targetFeasible: targetFeasible,
      targetPriceRaw: targetPriceRaw,
      targetPrice: targetPrice,
      targetActualMarginRate: targetActualMarginRate,
      varcost: varcost,
      contribution: contribution,
      lossPerCup: lossPerCup,
      bepCups: bepCups,
      bepPerDay: bepPerDay,
      components: components
    };
  }

  /* ---------- 원재료 줄 그리기 ---------- */
  function unitOptions(selected) {
    return UNIT_ORDER.map(function (u) {
      return '<option value="' + u + '"' + (u === selected ? ' selected' : '') + '>' + u + '</option>';
    }).join('');
  }
  function valAttr(v) {
    if (v === null || v === undefined || v === '') return '';
    return esc(String(v));
  }
  function buildRowHtml(row, idx) {
    var n = idx + 1;
    return '' +
      '<div class="ing-row" data-row="' + idx + '" role="group" aria-label="원재료 ' + n + '">' +
        '<div class="ing-head">' +
          '<div class="field">' +
            '<label for="ing-' + idx + '-name">항목명</label>' +
            '<input type="text" id="ing-' + idx + '-name" class="ing-name" data-k="name" maxlength="20" placeholder="예: 원두" value="' + esc(row.name || '') + '" autocomplete="off">' +
          '</div>' +
          '<button type="button" class="icon-btn" data-action="del" aria-label="원재료 ' + n + ' 줄 삭제" title="이 줄 삭제">' +
            '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="ing-grid">' +
          '<div class="field">' +
            '<label for="ing-' + idx + '-buyPrice">구매 가격 <span class="unit">원</span></label>' +
            '<input type="number" id="ing-' + idx + '-buyPrice" class="ing-buyPrice" data-k="buyPrice" inputmode="numeric" min="0" step="100" placeholder="0" value="' + valAttr(row.buyPrice) + '" autocomplete="off">' +
          '</div>' +
          '<div class="field">' +
            '<label for="ing-' + idx + '-buyQty">구매량</label>' +
            '<div class="qty-pair">' +
              '<input type="number" id="ing-' + idx + '-buyQty" class="ing-buyQty" data-k="buyQty" inputmode="decimal" min="0" step="any" placeholder="0" value="' + valAttr(row.buyQty) + '" autocomplete="off">' +
              '<select id="ing-' + idx + '-buyUnit" class="ing-buyUnit" data-k="buyUnit" aria-label="구매량 단위">' + unitOptions(row.buyUnit) + '</select>' +
            '</div>' +
          '</div>' +
          '<div class="field ing-field-use">' +
            '<label for="ing-' + idx + '-useQty">1잔 사용량</label>' +
            '<div class="qty-pair">' +
              '<input type="number" id="ing-' + idx + '-useQty" class="ing-useQty" data-k="useQty" inputmode="decimal" min="0" step="any" placeholder="0" value="' + valAttr(row.useQty) + '" autocomplete="off">' +
              '<select id="ing-' + idx + '-useUnit" class="ing-useUnit" data-k="useUnit" aria-label="1잔 사용량 단위">' + unitOptions(row.useUnit) + '</select>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<p class="ing-cost-line"><span class="ing-cost-label">이 줄의 잔당 원재료비</span><strong class="ing-cost">0원</strong></p>' +
        '<p class="ing-err" role="alert" hidden></p>' +
      '</div>';
  }

  function updateAddButton(count) {
    var btn = $('#addRowBtn');
    if (!btn) return;
    var full = count >= POLICY.maxIngredients;
    btn.disabled = full;
    if (full) btn.setAttribute('title', '재료는 최대 ' + POLICY.maxIngredients + '줄까지 넣을 수 있어요');
    else btn.removeAttribute('title');
    var cnt = $('#ingCount');
    if (cnt) cnt.textContent = count + ' / ' + POLICY.maxIngredients + '줄';
  }

  function rebuildRows(rows, focusSelector) {
    var box = $('#ingRows');
    if (!box) return;
    box.innerHTML = rows.map(buildRowHtml).join('');
    updateAddButton(rows.length);
    if (focusSelector) {
      var el = box.parentNode.querySelector(focusSelector);
      if (el && typeof el.focus === 'function') {
        try { el.focus(); } catch (e) { /* ignore */ }
      }
    }
  }

  function readIngredientRows() {
    return $$('#ingRows .ing-row').map(function (el) {
      function v(k) { var f = el.querySelector('[data-k="' + k + '"]'); return f ? f.value : ''; }
      return {
        name: v('name'),
        buyPrice: nonNegOrNull(v('buyPrice')),
        buyQty: nonNegOrNull(v('buyQty')),
        buyUnit: v('buyUnit'),
        useQty: nonNegOrNull(v('useQty')),
        useUnit: v('useUnit')
      };
    });
  }

  function readInputs() {
    return {
      menuName: ($('#menuName') || {}).value || '',
      price: num(($('#price') || {}).value),
      targetMarginPct: num(($('#targetMargin') || {}).value),
      ingredients: readIngredientRows(),
      lossPct: num(($('#lossPct') || {}).value),
      packCost: num(($('#packCost') || {}).value),
      wage: num(($('#wage') || {}).value),
      minutes: num(($('#minutes') || {}).value),
      monthlyFixed: num(($('#monthlyFixed') || {}).value),
      feePct: num(($('#feePct') || {}).value),
      dailyCups: num(($('#dailyCups') || {}).value),
      daysPerMonth: num(($('#daysPerMonth') || {}).value)
    };
  }

  function setField(sel, v) {
    var el = $(sel);
    if (!el) return;
    el.value = (v === null || v === undefined) ? '' : v;
  }

  function applyInputs(inp) {
    var d = normalizeInputs(inp);
    setField('#menuName', d.menuName);
    setField('#price', d.price);
    setField('#targetMargin', d.targetMarginPct);
    setField('#lossPct', d.lossPct);
    setField('#packCost', d.packCost);
    setField('#wage', d.wage);
    setField('#minutes', d.minutes);
    setField('#monthlyFixed', d.monthlyFixed);
    setField('#feePct', d.feePct);
    setField('#dailyCups', d.dailyCups);
    setField('#daysPerMonth', d.daysPerMonth);
    rebuildRows(d.ingredients);
  }

  /* ---------- 결과 그리기 ---------- */
  function setText(sel, text) { var el = $(sel); if (el) el.textContent = text; }
  function showEl(sel, show) { var el = $(sel); if (el) el.hidden = !show; }

  function renderResult(inp, res) {
    var name = String(inp.menuName || '').trim() || '이름 없는 메뉴';
    var price = res.price;

    setText('#resultMenu', name + ' · 판매가 ' + fmtWon(price) + ' (부가세 포함)');
    setText('#totalCost', fmtWon(res.totalCost));
    setText('#totalCostSub', price > 0
      ? (res.totalCost > price
        ? '판매가보다 원가가 더 커요 — 판매가의 ' + fmtPct1(res.costRate)
        : '판매가 ' + fmtWon(price) + ' 중 ' + fmtPct1(res.costRate) + '가 원가예요')
      : '판매가를 입력하면 원가율을 알려 드려요');

    setText('#marginWon', fmtWon(res.margin));
    setText('#marginRate', fmtPct1(res.marginRate));
    setText('#costRate', fmtPct1(res.costRate));
    var marginStat = $('.stat-margin');
    if (marginStat) marginStat.classList.toggle('is-negative', res.margin < 0);

    /* 판매가 경고 */
    var warn = $('#priceWarn');
    if (warn) {
      var wText = '';
      if (price <= 0) {
        wText = '판매가를 입력해 주세요. 0원보다 큰 금액을 넣으면 마진을 계산해요.';
        warn.classList.remove('warn-loss');
      } else if (res.margin < 0) {
        wText = '지금 판매가로는 1잔 팔 때마다 ' + fmtWon(-res.margin) + ' 손해예요. 1잔 총원가 ' + fmtWon(res.totalCost) + '이 판매가보다 비싸요.';
        warn.classList.add('warn-loss');
      }
      warn.textContent = wText;
      warn.hidden = !wText;
    }

    /* 원가 구성 목록 */
    setText('#lossLabel', '로스 ' + fmtPctTrim(res.lossPct) + ' 반영');
    setText('#costIngredient', fmtWon(res.ingCost));
    setText('#costPack', fmtWon(res.pack));
    setText('#laborFormula', fmtInt(res.wage) + '원 × ' + fmtNumTrim(res.minutes) + '분 ÷ 60');
    setText('#costLabor', fmtWon(res.labor));
    setText('#fixedFormula', res.monthlyCups > 0
      ? '월 ' + fmtWon(res.monthlyFixed) + ' ÷ ' + fmtInt(res.monthlyCups) + '잔'
      : '월 ' + fmtWon(res.monthlyFixed) + ' ÷ 판매 잔 수 0잔');
    setText('#costFixed', fmtWon(res.fixedPerCup));
    setText('#feeFormula', fmtWon(price) + ' × ' + fmtPctTrim(res.feePct));
    setText('#costFee', fmtWon(res.fee));
    setText('#totalCostList', fmtWon(res.totalCost));

    /* 03 카드 안내 */
    setText('#monthlyCupsInline', fmtInt(res.monthlyCups) + '잔');

    /* 원재료 요약 */
    var ingSummary = $('#ingSummary');
    if (ingSummary) {
      if (res.rows.length === 0) {
        ingSummary.textContent = '재료를 추가하면 원재료비를 계산해요';
      } else {
        ingSummary.textContent = '재료 합계 ' + fmtWonExact(res.rawIngredientSum) + ' → 로스 ' + fmtPctTrim(res.lossPct) + ' 반영 ' + fmtWonExact(res.ingCost);
      }
    }
    var ingWarn = $('#ingWarn');
    if (ingWarn) {
      if (res.invalidRows > 0) {
        ingWarn.textContent = '단위가 맞지 않거나 구매량이 0인 줄(' + res.invalidRows + '줄)은 원재료비에서 빼고 계산했어요.';
        ingWarn.hidden = false;
      } else {
        ingWarn.textContent = '';
        ingWarn.hidden = true;
      }
    }

    /* 줄별 원재료비 */
    var rowEls = $$('#ingRows .ing-row');
    rowEls.forEach(function (el, i) {
      var rr = res.rows[i];
      if (!rr) return;
      var costEl = el.querySelector('.ing-cost');
      var errEl = el.querySelector('.ing-err');
      if (costEl) costEl.textContent = rr.valid ? fmtWon(rr.cost) : '—';
      el.classList.toggle('is-error', !rr.valid);
      if (errEl) {
        errEl.textContent = rr.valid ? '' : rr.error;
        errEl.hidden = rr.valid;
      }
    });

    /* 원가 구성 막대 */
    var bar = $('#compBar');
    var legend = $('#compLegend');
    if (bar && legend) {
      if (res.totalCost > 0) {
        var segs = '';
        var labels = [];
        res.components.forEach(function (c) {
          if (c.share > 0) {
            segs += '<span class="stack-seg" style="width:' + c.share.toFixed(3) + '%;background:' + c.color + '"></span>';
          }
          labels.push(c.name + ' ' + fmtPct1(c.share));
        });
        bar.innerHTML = segs;
        bar.setAttribute('aria-label', '원가 구성 비율: ' + labels.join(', '));
      } else {
        bar.innerHTML = '<span class="stack-empty">원가 항목을 입력하면 비율이 보여요</span>';
        bar.setAttribute('aria-label', '원가 구성 비율: 원가 항목을 입력하면 비율이 보여요');
      }
      legend.innerHTML = res.components.map(function (c) {
        return '<li><span class="dot" style="background:' + c.color + '"></span>' +
          '<span class="lg-name">' + esc(c.name) + '</span>' +
          '<span class="lg-val">' + fmtWon(c.value) + ' · ' + fmtPct1(c.share) + '</span></li>';
      }).join('');
    }

    /* 목표 마진 판매가 */
    setText('#targetMarginLabel', fmtPctTrim(res.targetPct));
    var targetPriceEl = $('#targetPrice');
    if (res.targetPrice === null) {
      if (targetPriceEl) targetPriceEl.textContent = '계산할 수 없어요';
      if (targetPriceEl) targetPriceEl.classList.add('is-na');
      setText('#targetDiff', '목표 마진율과 수수료율의 합이 100% 이상이면 목표 판매가를 정할 수 없어요. 둘 중 하나를 낮춰 주세요.');
      setText('#targetActual', '');
      showEl('#targetActual', false);
    } else {
      if (targetPriceEl) targetPriceEl.textContent = fmtWon(res.targetPrice);
      if (targetPriceEl) targetPriceEl.classList.remove('is-na');
      var diff = res.targetPrice - price;
      if (price <= 0) {
        setText('#targetDiff', '판매가를 입력하면 필요한 인상액을 알려 드려요');
      } else if (diff > 0) {
        setText('#targetDiff', '현재 판매가보다 ' + fmtWon(diff) + ' 올리면 목표 마진');
      } else if (diff === 0) {
        setText('#targetDiff', '지금 판매가가 이미 목표 마진을 채워요');
      } else {
        setText('#targetDiff', '현재 판매가보다 ' + fmtWon(-diff) + ' 내려도 목표 마진을 지켜요');
      }
      if (res.targetActualMarginRate !== null) {
        setText('#targetActual', fmtWon(res.targetPrice) + '에서 실제 마진율 ' + fmtPct1(res.targetActualMarginRate));
        showEl('#targetActual', true);
      } else {
        setText('#targetActual', '');
        showEl('#targetActual', false);
      }
    }

    /* 손익분기 */
    var bepEl = $('#bepCups');
    var lossWarn = $('#lossWarn');
    setText('#bepRule', '변동원가 = 원재료(로스 반영) + 부자재 + 판매 수수료 = ' + fmtWonExact(res.varcost) +
      ', 1잔 공헌이익 ' + fmtWonExact(res.contribution) + '. 인건비·고정비 배분은 잔당 원가에 들어가고, 이 손익분기는 고정비를 건지는 잔 수예요 — 인건비를 따로 주는 가게라면 인건비까지 건지려면 더 팔아야 해요.');
    if (res.contribution > 0) {
      if (bepEl) { bepEl.textContent = fmtInt(res.bepCups) + '잔'; bepEl.classList.remove('is-na'); }
      if (res.monthlyFixed <= 0) {
        setText('#bepSub', '월 고정비가 0원이라 1잔부터 바로 마진이에요');
        showEl('#bepCompare', false);
      } else if (res.bepCups === 0) {
        setText('#bepSub', '월 고정비가 아주 작아 1잔이면 고정비를 건져요');
        showEl('#bepCompare', false);
      } else if (res.bepPerDay !== null) {
        setText('#bepSub', '한 달에 ' + fmtInt(res.bepCups) + '잔 팔면 고정비를 건져요 · 하루 ' + fmtInt(res.bepPerDay) + '잔(' + fmtNumTrim(res.days) + '일 영업 기준, 올림)');
        if (res.monthlyCups > 0) {
          var gap = res.monthlyCups - res.bepCups;
          setText('#bepCompare', gap >= 0
            ? '입력한 하루 ' + fmtNumTrim(res.dailyCups) + '잔(월 ' + fmtInt(res.monthlyCups) + '잔)이면 손익분기보다 ' + fmtInt(gap) + '잔 더 팔아요'
            : '입력한 하루 ' + fmtNumTrim(res.dailyCups) + '잔(월 ' + fmtInt(res.monthlyCups) + '잔)은 손익분기보다 ' + fmtInt(-gap) + '잔 적어요');
          showEl('#bepCompare', true);
        } else {
          setText('#bepCompare', '하루 판매 잔 수와 월 영업일 수를 입력하면 손익분기와 비교해 드려요');
          showEl('#bepCompare', true);
        }
      } else {
        setText('#bepSub', '한 달에 ' + fmtInt(res.bepCups) + '잔 팔면 고정비를 건져요 · 월 영업일 수를 입력하면 하루 잔 수를 알려 드려요');
        showEl('#bepCompare', false);
      }
      if (lossWarn) { lossWarn.textContent = ''; lossWarn.hidden = true; }
    } else {
      if (bepEl) { bepEl.textContent = '—'; bepEl.classList.add('is-na'); }
      setText('#bepSub', '판매가가 변동원가보다 높아야 손익분기를 계산할 수 있어요');
      showEl('#bepCompare', false);
      if (lossWarn) {
        if (price <= 0) {
          lossWarn.textContent = '판매가가 변동원가보다 낮아 팔수록 손해예요. 변동원가(원재료 + 부자재 + 수수료)는 ' + fmtWonExact(res.varcost) + '이에요 — 판매가를 이보다 높게 정해 주세요.';
        } else {
          lossWarn.textContent = '판매가가 변동원가보다 낮아 팔수록 손해예요. 1잔 팔 때마다 변동원가 ' + fmtWonExact(res.varcost) + '에 ' + fmtWonExact(res.lossPerCup) + ' 부족해요.';
        }
        lossWarn.hidden = false;
      }
    }

    /* 부가세 안내 (동적) */
    var vat = Math.round(price / 11); /* 공급대가 ÷ 11 = 부가세 */
    setText('#vatPrice', fmtWon(price));
    setText('#vatAmount', fmtWon(vat));
    setText('#vatSupply', fmtWon(price - vat));

    /* 모바일 하단 요약 */
    setText('#stickyCost', fmtWon(res.totalCost));
    setText('#stickyMargin', fmtPct1(res.marginRate));
  }

  /* ---------- 저장 ---------- */
  function persistInputs(inp) {
    try { localStorage.setItem(KEYS.inputs, JSON.stringify(inp)); } catch (e) { /* 저장 공간 부족 등은 무시 */ }
  }
  function loadStoredInputs() {
    try {
      var raw = localStorage.getItem(KEYS.inputs);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      return (obj && typeof obj === 'object') ? normalizeInputs(obj) : null;
    } catch (e) { return null; }
  }

  var state = { menus: [] };
  function loadMenus() {
    state.menus = [];
    try {
      var raw = localStorage.getItem(KEYS.menus);
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) arr = [];
      state.menus = arr.filter(function (m) {
        return m && typeof m === 'object' && typeof m.name === 'string';
      }).slice(0, POLICY.maxSavedMenus).map(function (m, i) {
        return {
          id: typeof m.id === 'string' && m.id ? m.id : ('m' + i + Date.now().toString(36)),
          name: m.name.slice(0, 30),
          savedAt: typeof m.savedAt === 'string' ? m.savedAt : '',
          price: num(m.price),
          totalCost: num(m.totalCost),
          marginWon: num(m.marginWon),
          marginRate: num(m.marginRate),
          inputs: m.inputs ? normalizeInputs(m.inputs) : null
        };
      });
    } catch (e) { state.menus = []; }
  }
  function saveMenus() {
    try { localStorage.setItem(KEYS.menus, JSON.stringify(state.menus)); } catch (e) { /* ignore */ }
  }

  var statusTimers = {};
  function setStatus(sel, msg) {
    var el = $(sel);
    if (!el) return;
    el.textContent = msg;
    if (statusTimers[sel]) clearTimeout(statusTimers[sel]);
    statusTimers[sel] = setTimeout(function () {
      if (el.textContent === msg) el.textContent = '';
    }, 4000);
  }

  function renderSaved() {
    var body = $('#savedBody');
    var wrap = $('#savedTableWrap');
    var empty = $('#savedEmpty');
    var count = $('#savedCount');
    if (count) count.textContent = state.menus.length + ' / ' + POLICY.maxSavedMenus;
    if (!body || !wrap || !empty) return;

    if (state.menus.length === 0) {
      body.innerHTML = '';
      wrap.hidden = true;
      empty.hidden = false;
      return;
    }
    wrap.hidden = false;
    empty.hidden = true;

    var bestId = null;
    if (state.menus.length >= 2) {
      var best = -Infinity;
      state.menus.forEach(function (m) {
        if (m.marginRate > best) { best = m.marginRate; bestId = m.id; }
      });
    }

    body.innerHTML = state.menus.map(function (m) {
      var neg = m.marginWon < 0 ? ' sv-margin-neg' : '';
      var negRate = m.marginRate < 0 ? ' sv-margin-neg' : '';
      return '<tr data-id="' + esc(m.id) + '">' +
        '<th scope="row" data-label="메뉴명"><span class="sv-name-text">' + esc(m.name) + '</span>' +
          (m.id === bestId ? '<span class="sv-best">마진 1위</span>' : '') + '</th>' +
        '<td data-label="판매가">' + fmtWon(m.price) + '</td>' +
        '<td data-label="1잔 총원가">' + fmtWon(m.totalCost) + '</td>' +
        '<td data-label="1잔 마진" class="sv-margin' + neg + '">' + fmtWon(m.marginWon) + '</td>' +
        '<td data-label="마진율" class="sv-rate' + negRate + '">' + fmtPct1(m.marginRate) + '</td>' +
        '<td data-label="관리" class="sv-actions">' +
          '<button type="button" class="sv-btn sv-btn-load" data-action="load" data-id="' + esc(m.id) + '" aria-label="' + esc(m.name) + ' 불러오기">불러오기</button>' +
          '<button type="button" class="sv-btn sv-btn-del" data-action="delete" data-id="' + esc(m.id) + '" aria-label="' + esc(m.name) + ' 삭제">삭제</button>' +
        '</td>' +
      '</tr>';
    }).join('');
  }

  function onSaveMenu() {
    var inp = readInputs();
    var res = compute(inp);
    var name = String(inp.menuName || '').trim().slice(0, 30) || '이름 없는 메뉴';
    var entry = {
      id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: name,
      savedAt: new Date().toISOString(),
      price: res.price,
      totalCost: res.totalCost,
      marginWon: res.margin,
      marginRate: res.marginRate,
      inputs: inp
    };
    var replaced = false;
    for (var i = 0; i < state.menus.length; i++) {
      if (state.menus[i].name === name) {
        entry.id = state.menus[i].id;
        state.menus.splice(i, 1);
        replaced = true;
        break;
      }
    }
    state.menus.unshift(entry);
    var removedName = '';
    if (state.menus.length > POLICY.maxSavedMenus) {
      var removed = state.menus.pop();
      removedName = removed ? removed.name : '';
    }
    saveMenus();
    renderSaved();
    var msg;
    if (replaced) msg = '‘' + name + '’ 최신 값으로 바꿨어요.';
    else if (removedName) msg = '최대 ' + POLICY.maxSavedMenus + '개라 가장 오래된 ‘' + removedName + '’을(를) 지우고 ‘' + name + '’을(를) 저장했어요.';
    else msg = '‘' + name + '’ 저장했어요. 아래 ‘저장한 메뉴 비교’에서 나란히 볼 수 있어요.';
    setStatus('#resultStatus', msg);
  }

  /* ---------- 요약 텍스트 · 복사 · 인쇄 ---------- */
  function buildSummaryText(inp, res) {
    var name = String(inp.menuName || '').trim() || '이름 없는 메뉴';
    var lines = [
      '[한잔 셈] 카페 원가계산기 — ' + name,
      '판매가 ' + fmtWon(res.price) + ' (부가세 포함) · 1잔 총원가 ' + fmtWon(res.totalCost),
      '1잔 마진 ' + fmtWon(res.margin) + ' · 마진율 ' + fmtPct1(res.marginRate) + ' · 원가율 ' + fmtPct1(res.costRate),
      '원가 구성: 원재료 ' + fmtWon(res.ingCost) + '(로스 ' + fmtPctTrim(res.lossPct) + ' 반영) + 포장·부자재 ' + fmtWon(res.pack) +
        ' + 인건비 ' + fmtWon(res.labor) + ' + 고정비 배분 ' + fmtWon(res.fixedPerCup) + ' + 판매 수수료 ' + fmtWon(res.fee)
    ];
    if (res.targetPrice === null) {
      lines.push('목표 마진 ' + fmtPctTrim(res.targetPct) + ' 달성 판매가: 계산할 수 없음(목표 마진율 + 수수료율이 100% 미만이어야 해요)');
    } else {
      var diff = res.targetPrice - res.price;
      var diffText = res.price <= 0 ? '판매가를 입력하면 인상액을 알려 드려요'
        : (diff > 0 ? '현재 판매가보다 ' + fmtWon(diff) + ' 올리면 목표 마진'
          : (diff === 0 ? '지금 판매가가 이미 목표 마진' : '현재 판매가보다 ' + fmtWon(-diff) + ' 내려도 목표 마진'));
      lines.push('목표 마진 ' + fmtPctTrim(res.targetPct) + ' 달성 판매가: ' + fmtWon(res.targetPrice) + ' (' + diffText + ')');
    }
    if (res.contribution > 0) {
      lines.push('손익분기: 한 달에 ' + fmtInt(res.bepCups) + '잔' +
        (res.bepPerDay !== null ? ' (하루 ' + fmtInt(res.bepPerDay) + '잔 · ' + fmtNumTrim(res.days) + '일 영업 기준)' : '') +
        ' — 월 고정비 ÷ (판매가 − 변동원가)');
    } else {
      lines.push('손익분기: 판매가가 변동원가보다 낮아 팔수록 손해 (변동원가 ' + fmtWonExact(res.varcost) + ')');
    }
    lines.push('변동원가 ' + fmtWonExact(res.varcost) + ' · 1잔 공헌이익 ' + fmtWonExact(res.contribution));
    lines.push('※ 참고용 모의계산 · 화면 금액은 원 단위 반올림 · 부가세 별도 단순화 금액');
    return lines.join('\n');
  }

  function legacyCopy(text) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve(); else reject(new Error('copy failed'));
      } catch (e) { reject(e); }
    });
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return legacyCopy(text);
  }

  /* ---------- 배너 슬롯 렌더 (config.js 로 켬 · 기본 전부 꺼짐) ---------- */
  function renderSlots() {
    var kit = CFG.paidKit || {};
    var kitSlot = document.getElementById('paid-kit-slot');
    if (kitSlot) {
      if (kit.enabled && kit.url) {
        kitSlot.hidden = false;
        kitSlot.setAttribute('data-slot-state', 'active');
        kitSlot.innerHTML =
          '<aside class="promo-card promo-kit" id="paid-kit-card" aria-label="' + esc(kit.title || '연결 배너') + '">' +
            '<div class="promo-body">' +
              '<span class="promo-badge">' + esc(kit.badge || '추천') + '</span>' +
              '<h3 class="promo-title">' + esc(kit.title || '') + '</h3>' +
              '<p class="promo-desc">' + esc(kit.description || '') + '</p>' +
              (kit.note ? '<p class="promo-note">' + esc(kit.note) + '</p>' : '') +
            '</div>' +
            '<div class="promo-action">' +
              '<a class="btn btn-primary" id="paid-kit-cta" href="' + esc(kit.url) + '" target="_blank" rel="' + esc(kit.rel || 'noopener') + '">' + esc(kit.ctaLabel || '보러 가기') + '</a>' +
            '</div>' +
          '</aside>';
      } else {
        kitSlot.hidden = true; kitSlot.setAttribute('data-slot-state', 'off'); kitSlot.innerHTML = '';
      }
    }

    var cp = CFG.coupangBanner || {};
    var cpSlot = document.getElementById('coupang-banner-slot');
    if (cpSlot) {
      if (cp.enabled && cp.url) {
        cpSlot.hidden = false; cpSlot.setAttribute('data-slot-state', 'active');
        cpSlot.innerHTML =
          '<aside class="promo-card promo-coupang" id="coupang-banner" aria-label="' + esc(cp.title || '쿠팡 파트너스 배너') + '">' +
            (cp.imageUrl ? '<img class="promo-image" src="' + esc(cp.imageUrl) + '" alt="" loading="lazy">' : '') +
            '<div class="promo-body">' +
              '<span class="promo-badge promo-badge-coupang">' + esc(cp.badge || '쿠팡 파트너스') + '</span>' +
              '<h3 class="promo-title">' + esc(cp.title || '') + '</h3>' +
              '<p class="promo-desc">' + esc(cp.description || '') + '</p>' +
              '<p class="promo-disclosure" id="coupang-disclosure">' + esc(cp.disclosure || '') + '</p>' +
            '</div>' +
            '<div class="promo-action"><a class="btn btn-primary" id="coupang-cta" href="' + esc(cp.url) + '" target="_blank" rel="noopener sponsored">' + esc(cp.ctaLabel || '보러 가기') + '</a></div>' +
          '</aside>';
      } else {
        cpSlot.hidden = true; cpSlot.setAttribute('data-slot-state', 'off'); cpSlot.innerHTML = '';
      }
    }

    var cm = CFG.coupangMidBanner || {};
    var cmSlot = document.getElementById('coupang-mid-slot');
    if (cmSlot) {
      if (cm.enabled && cm.url) {
        cmSlot.hidden = false; cmSlot.setAttribute('data-slot-state', 'active');
        cmSlot.innerHTML =
          '<a class="tip-pick" id="coupang-mid-card" href="' + esc(cm.url) + '" target="_blank" rel="noopener sponsored">' +
            (cm.kicker ? '<span class="tip-pick-kicker">' + esc(cm.kicker) + '</span>' : '') +
            '<span class="tip-pick-title">' + esc(cm.title || '') + '</span>' +
            '<span class="tip-pick-desc">' + esc(cm.description || '') + '</span>' +
            '<span class="tip-pick-more" id="coupang-mid-cta">' + esc(cm.ctaLabel || '자세히 보기') + ' <span aria-hidden="true">→</span></span>' +
            '<span class="tip-pick-foot"><span class="tip-pick-partner">쿠팡 파트너스</span><span id="coupang-mid-disclosure">' + esc(cm.disclosure || '') + '</span></span>' +
          '</a>';
      } else {
        cmSlot.hidden = true; cmSlot.setAttribute('data-slot-state', 'off'); cmSlot.innerHTML = '';
      }
    }
  }

  /* ---------- 렌더 ---------- */
  function render(shouldSave) {
    var box = $('#ingRows');
    if (!box) return;
    var inp = readInputs();
    var rowResults = inp.ingredients.map(computeRow);
    var res = compute(inp, rowResults);
    renderResult(inp, res);
    if (shouldSave) persistInputs(inp);
    return { inputs: inp, result: res };
  }

  /* ---------- 초기화 ---------- */
  function init() {
    var box = $('#ingRows');
    if (!box) return;

    renderSlots();

    var stored = loadStoredInputs();
    applyInputs(stored || DEFAULTS);
    loadMenus();
    renderSaved();
    render(false);

    /* 입력 변화 → 실시간 계산 */
    ['#cardBasic', '#cardIng', '#cardLabor'].forEach(function (sel) {
      var card = $(sel);
      if (!card) return;
      function handler(ev) {
        if (ev.target && ev.target.closest && ev.target.closest('.ing-rows')) return;
        render(true);
      }
      card.addEventListener('input', handler);
      card.addEventListener('change', handler);
    });

    /* 원재료 줄 입력·삭제 */
    box.addEventListener('input', function () { render(true); });
    box.addEventListener('change', function () { render(true); });
    box.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-action="del"]') : null;
      if (!btn) return;
      var rowEl = btn.closest('.ing-row');
      var idx = rowEl ? Number(rowEl.getAttribute('data-row')) : -1;
      var rows = readIngredientRows();
      if (idx >= 0 && idx < rows.length) rows.splice(idx, 1);
      rebuildRows(rows);
      render(true);
      var addBtn = $('#addRowBtn');
      if (addBtn) { try { addBtn.focus(); } catch (e) { /* ignore */ } }
    });

    /* 재료 추가 */
    var addBtn = $('#addRowBtn');
    if (addBtn) {
      addBtn.addEventListener('click', function () {
        var rows = readIngredientRows();
        if (rows.length >= POLICY.maxIngredients) return;
        rows.push({ name: '', buyPrice: null, buyQty: null, buyUnit: 'g', useQty: null, useUnit: 'g' });
        rebuildRows(rows, '#ing-' + (rows.length - 1) + '-name');
        render(true);
      });
    }

    /* 메뉴 저장 */
    var saveBtn = $('#saveMenuBtn');
    if (saveBtn) saveBtn.addEventListener('click', onSaveMenu);

    /* 결과 복사 */
    var copyBtn = $('#copyBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var inp = readInputs();
        var res = compute(inp);
        copyText(buildSummaryText(inp, res)).then(function () {
          setStatus('#resultStatus', '결과를 복사했어요. 메모·메신저에 붙여 넣어 보세요.');
        }).catch(function () {
          setStatus('#resultStatus', '복사가 막혀 있어요. 화면의 숫자를 직접 선택해 복사해 주세요.');
        });
      });
    }

    /* 인쇄 */
    var printBtn = $('#printBtn');
    if (printBtn) {
      printBtn.addEventListener('click', function () {
        try { window.print(); } catch (e) { /* ignore */ }
      });
    }

    /* 저장한 메뉴: 불러오기 · 삭제 */
    var savedBody = $('#savedBody');
    if (savedBody) {
      savedBody.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
        if (!btn) return;
        var id = btn.getAttribute('data-id');
        var action = btn.getAttribute('data-action');
        var idx = -1;
        for (var i = 0; i < state.menus.length; i++) if (state.menus[i].id === id) { idx = i; break; }
        if (idx < 0) return;
        var menu = state.menus[idx];
        if (action === 'delete') {
          state.menus.splice(idx, 1);
          saveMenus();
          renderSaved();
          setStatus('#savedStatus', '‘' + menu.name + '’ 삭제했어요.');
        } else if (action === 'load') {
          if (!menu.inputs) {
            setStatus('#savedStatus', '이 메뉴는 불러올 입력값이 없어요. 다시 계산해 저장해 주세요.');
            return;
          }
          applyInputs(menu.inputs);
          render(true);
          setStatus('#savedStatus', '‘' + menu.name + '’ 값을 불러왔어요. 고친 뒤 ‘이 메뉴 저장’을 누르면 최신 값으로 바뀌어요.');
          var basic = $('#cardBasic');
          if (basic && basic.scrollIntoView) {
            try { basic.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* ignore */ }
          }
        }
      });
    }

    /* 전체 지우기 (두 단계 확인) */
    var clearBtn = $('#clearBtn');
    var clearConfirm = $('#clearConfirm');
    var clearApply = $('#clearApply');
    var clearCancel = $('#clearCancel');
    if (clearBtn && clearConfirm) {
      clearBtn.addEventListener('click', function () {
        clearConfirm.hidden = false;
        if (clearCancel) { try { clearCancel.focus(); } catch (e) { /* ignore */ } }
      });
      if (clearCancel) {
        clearCancel.addEventListener('click', function () {
          clearConfirm.hidden = true;
          try { clearBtn.focus(); } catch (e) { /* ignore */ }
        });
      }
      if (clearApply) {
        clearApply.addEventListener('click', function () {
          try {
            localStorage.removeItem(KEYS.inputs);
            localStorage.removeItem(KEYS.menus);
          } catch (e) { /* ignore */ }
          state.menus = [];
          clearConfirm.hidden = true;
          applyInputs(DEFAULTS);
          renderSaved();
          render(false);
          setStatus('#savedStatus', '입력값과 저장한 메뉴를 모두 지웠어요. 처음 예시 값으로 되돌렸어요.');
        });
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* 테스트·디버그용 공개 API (외부 요청 없음) */
  window.CafeCostApp = {
    POLICY: POLICY,
    KEYS: KEYS,
    DEFAULTS: DEFAULTS,
    normalizeInputs: normalizeInputs,
    computeRow: computeRow,
    compute: function (inp) { return compute(normalizeInputs(inp)); },
    format: { fmtWon: fmtWon, fmtWonExact: fmtWonExact, fmtPct1: fmtPct1, fmtPctTrim: fmtPctTrim, fmtInt: fmtInt }
  };
})();
