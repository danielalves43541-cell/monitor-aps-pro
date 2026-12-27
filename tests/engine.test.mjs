import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = path.resolve(__dirname, '../MONITOR_APS_PRO.html');
const html = fs.readFileSync(htmlPath, 'utf8');

function extractMainScript(sourceHtml) {
  const startMarker = '<script>\n    // -------------------------------------------------------------------------';
  const startIdx = sourceHtml.indexOf(startMarker);
  assert.ok(startIdx !== -1, 'Main <script> block not found');
  const endIdx = sourceHtml.lastIndexOf('</script>');
  assert.ok(endIdx > startIdx, 'Closing </script> not found');
  return sourceHtml.slice(startIdx + '<script>'.length, endIdx);
}

function createSandbox() {
  const elements = new Map();
  const makeEl = (id) => ({
    id,
    value: '',
    checked: false,
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    options: [
      { value: '2026-Q1', textContent: '2026-Q1' },
      { value: '2026-Q2', textContent: '2026-Q2' },
      { value: '2026-Q3', textContent: '2026-Q3' },
      { value: '2027-Q1', textContent: '2027-Q1' }
    ],
    classList: {
      add() {},
      remove() {},
      toggle() {}
    },
    addEventListener() {},
    appendChild(opt) {
      if (opt && opt.value) this.options.push(opt);
    },
    remove() {},
    click() {}
  });

  const toasts = [];
  const downloads = [];
  const storage = new Map();

  const documentStub = {
    documentElement: { style: { setProperty() {} } },
    body: {
      addEventListener() {},
      appendChild() {}
    },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeEl(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    },
    createElement(tag) {
      if (tag === 'a') {
        const a = {
          href: '',
          download: '',
          click() {
            downloads.push({ filename: this.download, href: this.href });
          },
          remove() {}
        };
        return a;
      }
      return makeEl(tag);
    }
  };

  class FakeBlob {
    constructor(parts, opts) {
      this.parts = parts;
      this.opts = opts;
    }
  }

  const sandbox = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    JSON,
    Promise,
    Error,
    isNaN,
    setTimeout,
    clearTimeout,
    document: documentStub,
    window: {
      addEventListener() {}
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    Blob: FakeBlob,
    URL: {
      createObjectURL: (blob) => {
        sandbox.__lastBlobText = blob.parts.join('');
        return 'blob:fake';
      },
      revokeObjectURL() {}
    },
    __toasts: toasts,
    __downloads: downloads,
    __elements: elements,
    __lastBlobText: ''
  };
  sandbox.window.document = documentStub;

  const scriptCode = extractMainScript(html) + `
    ;globalThis.__testApi = {
      state,
      parseDateFlexible,
      toNum,
      canonicalTeamKey,
      extractTeamIne,
      isNegativeText,
      evalPositiveVaccine,
      parseEsusCSV,
      evaluateAll,
      buildC7Summary,
      computeComponentIIIFromScores,
      computeTeamQuad,
      computeSlotNotaForEntry,
      sanitizeLogoDataUrl,
      downloadCSV,
      ensureQuadPeriodOption,
      generateAcsPackage,
      renderQuadEvolutionChart,
      showToast: (msg, type) => { __toasts.push({ msg, type }); }
    };
  `;

  // Intercept showToast inside sandbox
  vm.createContext(sandbox);
  vm.runInContext(scriptCode, sandbox);
  vm.runInContext('showToast = (msg, type = "info") => { __toasts.push({ msg, type }); };', sandbox);
  return sandbox;
}

test('HTML script syntax is valid and loads cleanly', () => {
  const sb = createSandbox();
  assert.ok(sb.__testApi.state);
});

test('parseDateFlexible rejects invalid calendar rollover dates like 31/02/2026', () => {
  const { parseDateFlexible } = createSandbox().__testApi;
  assert.equal(parseDateFlexible('31/02/2026'), null);
  assert.equal(parseDateFlexible('2026-02-30'), null);
  const valid = parseDateFlexible('28/02/2026');
  assert.ok(valid instanceof Date);
  assert.equal(valid.getFullYear(), 2026);
  assert.equal(valid.getMonth(), 1);
  assert.equal(valid.getDate(), 28);
});

test('toNum preserves dot decimals while supporting Brazilian thousands/comma decimals', () => {
  const { toNum } = createSandbox().__testApi;
  assert.equal(toNum('12.5'), 12.5);
  assert.equal(toNum('1.234,56'), 1234.56);
  assert.equal(toNum('1.200'), 1200);
  assert.equal(toNum('0,75'), 0.75);
  assert.ok(Number.isNaN(toNum('-')));
});

test('canonicalTeamKey and extractTeamIne prevent collisions between ESF 01 and eAP 01', () => {
  const { canonicalTeamKey, extractTeamIne } = createSandbox().__testApi;
  const k1 = canonicalTeamKey('ESF 01, 0000111111');
  const k2 = canonicalTeamKey('eAP 01, 0000222222');
  assert.notEqual(k1, k2);
  assert.equal(extractTeamIne('ESF 01, 0000111111'), '0000111111');
  assert.equal(extractTeamIne('eAP 01, 0000222222'), '0000222222');
});

test('Vaccine helpers reject negative strings like Não, 0, Recusou and future dates', () => {
  const { isNegativeText, evalPositiveVaccine } = createSandbox().__testApi;
  const ref = new Date(2026, 11, 31);
  const cutoff12 = new Date(2025, 11, 31);

  assert.equal(isNegativeText('Não'), true);
  assert.equal(isNegativeText('0'), true);
  assert.equal(isNegativeText('Recusou'), true);
  assert.equal(evalPositiveVaccine('Não', ref), false);
  assert.equal(evalPositiveVaccine('0', ref), false);
  assert.equal(evalPositiveVaccine('Recusou', ref), false);
  assert.equal(evalPositiveVaccine('15/01/2027', ref, cutoff12), false); // future
  assert.equal(evalPositiveVaccine('15/06/2026', ref, cutoff12), true);
  assert.equal(evalPositiveVaccine('Sim', ref), true);
});

test('C3 rejects dTpa="Não" and marks A/G expired during puerperium even without DUM', () => {
  const { state, parseEsusCSV, evaluateAll } = createSandbox().__testApi;
  state.refDate = new Date(2026, 11, 31);

  const csv = [
    'Relatório de Acompanhamento',
    'Equipe responsável:;ESF Centro, 0000123456',
    'Lista temática:;Gestação e puerpério',
    'Nome;Data de nascimento;CPF;CNS;Microárea;DUM;Data de desfecho;Quantidade de atendimentos até 12 semanas no pré-natal;dTpa;Exame de HIV no primeiro trimestre;Exame de Sífilis no primeiro trimestre;Exame de Hepatite B no primeiro trimestre;Exame de Hepatite C no primeiro trimestre;Quantidade de atendimentos no puerpério',
    'Maria Teste;10/05/1995;111.111.111-11;123456;01;-;15/12/2026;0;Não;Não;Não;Não;Não;1'
  ].join('\n');

  state.files = [parseEsusCSV(csv, 'c3.csv')];
  evaluateAll();
  const p = state.evaluated.C3.patients[0];
  assert.equal(p.practices.F.ok, false);
  assert.equal(p.practices.A.expired, true);
  assert.equal(p.practices.G.expired, true);
});

test('C2 enforces 30-day spacing on Tríplice Viral, excludes unborn babies, and ignores future vaccines', () => {
  const { state, parseEsusCSV, evaluateAll } = createSandbox().__testApi;
  state.refDate = new Date(2026, 11, 31);

  const csv = [
    'Relatório de Acompanhamento',
    'Equipe responsável:;ESF Centro, 0000123456',
    'Lista temática:;Desenvolvimento infantil',
    'Nome;Data de nascimento;CPF;CNS;Microárea;Data da primeira consulta;Quantidade de consultas até 24 meses;Quantidade de medições de peso/altura simultâneas até 24 meses;Data da primeira visita domiciliar;Data da segunda visita domiciliar;Difteria, Tétano, Pertusis, Hepatite B, Haemophilus Influenza B;Poliomielite;Sarampo, Caxumba, Rubéola;Pneumocócica',
    // Same-day duplicate Tríplice Viral -> must NOT count as 2 spaced doses
    'Bebe 1;01/06/2025;111;111;01;10/06/2025;9;9;10/06/2025;15/08/2025;01/08/2025 - PENTA | 01/10/2025 - PENTA | 01/12/2025 - PENTA;01/08/2025 - VIP | 01/10/2025 - VIP | 01/12/2025 - VIP;10/07/2026 - SCR | 10/07/2026 - SCR;01/08/2025 - PNEUMO | 01/10/2025 - PNEUMO',
    // Born after refDate -> excluded
    'Bebe Futuro;10/01/2027;222;222;01;-;0;0;-;-;-;-;-;-'
  ].join('\n');

  state.files = [parseEsusCSV(csv, 'c2.csv')];
  evaluateAll();
  assert.equal(state.evaluated.C2.den, 1);
  assert.equal(state.evaluated.C2.extra.excludedAge, 1);
  assert.equal(state.evaluated.C2.patients[0].practices.E.ok, false);
});

test('C6 rejects Influenza="Não" and C7 accepts Sexo="F", rejects HPV="0", and renormalizes empty strata', () => {
  const { state, parseEsusCSV, evaluateAll } = createSandbox().__testApi;
  state.refDate = new Date(2026, 11, 31);

  const c6csv = [
    'Equipe responsável:;ESF Sul, 0000123457',
    'Lista temática:;Pessoa idosa',
    'Nome;Data de nascimento;CPF;CNS;Microárea;Meses desde o último atendimento médico;Meses desde o último atendimento de enfermagem;Registros de peso e altura simultâneos nos últimos 12 meses;Últimas visitas domiciliares;Influenza (últimos 12 meses)',
    'Idoso 1;01/01/1950;333;333;01;3;-;1;01/02/2026 | 01/06/2026;Não'
  ].join('\n');

  const c7csv = [
    'Equipe responsável:;ESF Sul, 0000123457',
    'Lista temática:;Saúde da mulher',
    'Nome;Data de nascimento;CPF;CNS;Microárea;Sexo;Identidade de gênero;Data da última consulta de saúde sexual e reprodutiva;Exame de rastreamento de câncer de colo de útero última solicitação;Exame de rastreamento de câncer de colo de útero data última solicitação;Exame de rastreamento de câncer de colo de útero última avaliação;Exame de rastreamento de câncer de colo de útero data última avaliação;Exame de rastreamento de câncer de mama data Última solicitação;Exame de rastreamento de câncer de mama data Última avaliação;HPV',
    // Woman aged 30 with Sexo = "F", SSR + Colo done -> 100% of eligible strata (A=20, C=30 -> 50/50 -> 100%)
    'Mulher 30;01/01/1996;444;444;01;F;-;01/06/2026;Citopatológico;01/06/2026;-;-;-;-;-',
    // Girl aged 12 with HPV = "0" -> okB = false
    'Menina 12;01/01/2014;555;555;01;F;-;-;-;-;-;-;-;-;0'
  ].join('\n');

  state.files = [parseEsusCSV(c6csv, 'c6.csv'), parseEsusCSV(c7csv, 'c7.csv')];
  evaluateAll();

  assert.equal(state.evaluated.C6.patients[0].practices.D.ok, false);
  assert.equal(state.evaluated.C7.den, 2);
  assert.equal(state.evaluated.C7.patients[1].practices.B.ok, false);

  // Test C7 empty-stratum renormalization when only 30yo woman is in cohort
  const c7Only30 = state.evaluated.C7.patients.slice(0, 1);
  const summary30 = createSandbox().__testApi.buildC7Summary(c7Only30);
  assert.equal(Math.round(summary30.score), 100);
});

test('Partial Component III scores normalize to 0-10 scale', () => {
  const { computeComponentIIIFromScores, computeTeamQuad, computeSlotNotaForEntry } = createSandbox().__testApi;
  const comp = computeComponentIIIFromScores({ C4: 100, C5: 100, C6: 100 });
  assert.equal(comp.usedWeight, 3);
  assert.equal(comp.isPartial, true);
  assert.equal(comp.totalNota, 10);
  assert.equal(comp.concept, 'Ótimo');

  const quad = computeTeamQuad({
    teamLabel: 'ESF 01',
    months: {
      C1: [null, null, null, null],
      C2: [null, null, null, null],
      C3: [null, null, null, null],
      C4: [80, null, null, null],
      C5: [80, null, null, null],
      C6: [null, null, null, null],
      C7: [null, null, null, null]
    }
  });
  assert.equal(quad.notaFinal, 10);
  assert.equal(quad.isPartial, true);
  assert.equal(computeSlotNotaForEntry({ months: { C4: [80], C1: [], C2: [], C3: [], C5: [], C6: [], C7: [] } }, 0), 10);
});

test('Security: sanitizeLogoDataUrl, downloadCSV formula escaping, and generateAcsPackage empty filter', () => {
  const sb = createSandbox();
  const { sanitizeLogoDataUrl, downloadCSV, generateAcsPackage, state } = sb.__testApi;

  assert.equal(sanitizeLogoDataUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeLogoDataUrl('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.ok(sanitizeLogoDataUrl('data:image/png;base64,iVBORw0KGgo='));

  downloadCSV('test.csv', ['Nome', 'Saldo'], [['=CMD()', '-15.50']]);
  assert.ok(sb.__lastBlobText.includes('"\'=CMD()"'));
  assert.ok(sb.__lastBlobText.includes('"-15.50"'));

  state.activeTab = 'C4';
  state.evaluated.C4 = { patients: [{ name: 'Should Not Print', practices: {} }] };
  state.filteredNominal = [];
  generateAcsPackage();
  assert.ok(sb.__toasts.some((t) => t.msg.includes('Nenhum paciente encontrado')));
});

test('ensureQuadPeriodOption and C1 bell-curve chart bands', () => {
  const sb = createSandbox();
  const { ensureQuadPeriodOption, renderQuadEvolutionChart, state } = sb.__testApi;

  ensureQuadPeriodOption('2025-Q2');
  const sel = sb.document.getElementById('quad-period-select');
  assert.ok(sel.options.some((o) => o.value === '2025-Q2'));

  state.quadChartMetric = 'C1';
  state.quadChartScope = 'TEAM';
  state.quadSelectedTeam = 'esf 01';
  renderQuadEvolutionChart({
    'esf 01': {
      teamLabel: 'ESF 01',
      months: { C1: [60, 62, null, null], C2: [], C3: [], C4: [], C5: [], C6: [], C7: [] }
    }
  });
  const legendHtml = sb.document.getElementById('quad-chart-legend').innerHTML;
  assert.ok(legendHtml.includes('Verde 50–70%'));
});
