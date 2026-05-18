import type * as THREE from 'three';

export type RuleDoc = {
  attributes?: Record<string, any>;
  start?: string;
  rules: Record<string, { op: string; [k: string]: any }[]>;
};

export type FeatureCtx = {
  props: Record<string, any>;
};

export type Overrides = {
  levelH?: number;
  levels?: number;
  height?: number;
  facade?: { style?: 'residential'|'curtain'; wwr?: number; door?: boolean };
  roof?: { type?: 'flat'|'gable'; ratio?: number };
  wallColor?: string;
  moduleW?: number;
};

function safeEvalExpr(expr: string, vars: Record<string, any>): number {
  const allowed = /[^0-9a-zA-Z_$.+\-*/()\s]/g;
  if (allowed.test(expr)) throw new Error('Invalid characters in expr');
  const replaced = expr.replace(/\b[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*\b/g, (id) => {
    if (Object.prototype.hasOwnProperty.call(vars, id)) return String(vars[id]);
    return id; // leave as is; JS will throw if undefined
  });
  // eslint-disable-next-line no-new-func
  const fn = new Function(`return (${replaced});`);
  const v = fn();
  if (typeof v !== 'number' || !isFinite(v)) throw new Error('Expr not numeric');
  return v;
}

function getAttrValue(val: any, vars: Record<string, any>): any {
  if (val == null) return undefined;
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) return val; // 保持数组原样
  if (typeof val === 'object') {
    // rand(min, max) - 随机数
    if ('rand' in val && Array.isArray(val.rand) && val.rand.length === 2) {
      const [minV, maxV] = val.rand.map((v: any) => typeof v === 'number' ? v : getAttrValue(v, vars));
      return minV + Math.random() * (maxV - minV);
    }
    // randInt(min, max) - 随机整数
    if ('randInt' in val && Array.isArray(val.randInt) && val.randInt.length === 2) {
      const [minV, maxV] = val.randInt.map((v: any) => typeof v === 'number' ? v : getAttrValue(v, vars));
      return Math.floor(minV + Math.random() * (maxV - minV + 1));
    }
    // choice([...]) - 随机选择
    if ('choice' in val && Array.isArray(val.choice)) {
      const arr = val.choice;
      return arr[Math.floor(Math.random() * arr.length)];
    }
    // from - 引用属性
    if (val.from) {
      const path = String(val.from).split('.');
      let cur: any = vars;
      for (const p of path) cur = cur?.[p];
      return cur ?? val.default;
    }
    // expr - 表达式
    if (val.expr) {
      return safeEvalExpr(String(val.expr), vars);
    }
    // 普通对象，递归解析
    const out: any = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = getAttrValue(v, vars);
    }
    return out;
  }
  return val;
}

export function compileRule(doc: RuleDoc) {
  const start = doc.start || 'Lot';
  const rules = doc.rules || {};
  return { start, rules, attributes: doc.attributes || {} };
}

export function runRules(compiled: ReturnType<typeof compileRule>, featureCtx: FeatureCtx): Overrides {
  const ov: Overrides = {};
  const vars: Record<string, any> = { props: featureCtx.props };
  // evaluate attributes into vars
  for (const [k, v] of Object.entries(compiled.attributes)) {
    vars[k] = getAttrValue(v, vars);
  }
  // allow derived expressions referencing evaluated vars
  for (const [k, v] of Object.entries(compiled.attributes)) {
    if (typeof v === 'object' && v?.expr) vars[k] = getAttrValue(v, vars);
  }
  // project to known overrides if present
  if (typeof vars.levelH === 'number') ov.levelH = vars.levelH;
  if (typeof vars.levels === 'number') ov.levels = Math.max(1, Math.round(vars.levels));
  if (typeof vars.height === 'number') ov.height = vars.height;
  if (vars.facade) ov.facade = { ...ov.facade, ...vars.facade };
  if (vars.roof) ov.roof = { ...ov.roof, ...vars.roof };
  if (typeof vars.wallColor === 'string') ov.wallColor = vars.wallColor;
  if (typeof vars.moduleW === 'number') ov.moduleW = vars.moduleW;

  function applyRule(name: string) {
    const seq = compiled.rules[name];
    if (!seq) return;
    for (const step of seq) {
      switch (step.op) {
        case 'set':
          if (step.facade) ov.facade = { ...ov.facade, ...resolveObj(step.facade) };
          if (step.roof) ov.roof = { ...ov.roof, ...resolveObj(step.roof) };
          if (typeof step.levelH !== 'undefined') ov.levelH = num(step.levelH);
          if (typeof step.levels !== 'undefined') ov.levels = Math.max(1, Math.round(num(step.levels)));
          if (typeof step.height !== 'undefined') ov.height = num(step.height);
          break;
        case 'extrude':
          if (typeof step.h !== 'undefined') ov.height = num(step.h);
          break;
        case 'comp':
          // just call mapped rules if exist
          if (step.f?.side) applyRule(String(step.f.side));
          if (step.f?.top) applyRule(String(step.f.top));
          break;
        case 'splitY':
          // set levels based on repeat pattern if provided
          if (step.pattern) {
            // try to infer levels: first element h then repeat times
            const first = step.pattern[0];
            const rep = step.pattern.find((p: any) => p.repeat);
            const levelH = ov.levelH ?? num(first?.h ?? vars.levelH ?? 3.2);
            let levels = ov.levels ?? vars.levels;
            if (!levels && rep?.repeat) {
              const rv = num(rep.repeat);
              levels = 1 + Math.max(0, Math.round(rv));
            }
            if (levels) {
              ov.levelH = levelH; ov.levels = Math.max(1, Math.round(levels));
            }
            // apply ground/upper-specific sets if present by invoking their rules once
            for (const pat of step.pattern) {
              if (pat.rule) applyRule(String(pat.rule));
            }
          }
          break;
        case 'roof':
          ov.roof = ov.roof || {};
          if (step.type) ov.roof.type = String(step.type) as any;
          if (typeof step.ratio !== 'undefined') ov.roof.ratio = num(step.ratio);
          break;
        case 'facade':
          // marker; nothing to do at this stage
          break;
        default:
          break;
      }
    }
  }

  function num(v: any) { return typeof v === 'string' ? getAttrValue({ expr: v }, vars) : Number(v); }
  function resolveObj(o: any) {
    const out: any = {};
    for (const [k, v] of Object.entries(o)) out[k] = typeof v === 'string' && v.startsWith('$') ? vars[v.slice(1)] : (typeof v === 'string' ? getAttrValue({ expr: v }, vars) : v);
    return out;
  }

  applyRule(compiled.start);

  // finalize height/levels consistency
  if (ov.levels && ov.levelH && !ov.height) ov.height = ov.levels * ov.levelH;
  if (ov.height && ov.levelH && !ov.levels) ov.levels = Math.max(1, Math.round(ov.height / ov.levelH));

  return ov;
}
