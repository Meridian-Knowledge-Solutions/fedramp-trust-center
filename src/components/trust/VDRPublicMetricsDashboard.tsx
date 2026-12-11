import { useState, useEffect, useMemo } from "react";
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer,
  BarChart, Bar, Cell, CartesianGrid, PieChart, Pie, LineChart, Line, ReferenceLine,
} from "recharts";

import { BASE_PATH } from '../../config/theme';
import { TENANT } from '../../config/tenant';

// Console palette
const SIGNAL = "#34E0C4";  // teal — live / healthy / pass
const INDIGO = "#818CF8";  // brand / links
const AMBER = "#F2B85C";
const RED = "#F2607A";
const ASH = "#788596";
const FAINT = "#424E5C";
const INK = "#E8EEF4";
const LINE = "#1A222D";
const RAISE = "#0D1117";

// Severity / source colors recolored onto the console teal/indigo/amber/red scale
const SEV_COLORS: Record<string, string> = {
  CRITICAL: RED, HIGH: AMBER, MEDIUM: INDIGO, LOW: SIGNAL, INFO: FAINT
};

const SOURCE_COLORS: Record<string, string> = {
  Inspector: INDIGO, "Security Hub": INDIGO, Pentest: AMBER,
  Audit: AMBER, Incident: RED, SCA: SIGNAL,
  SAST: SIGNAL, DAST: INDIGO, External: ASH
};

// Detection-source keys arrive lowercased with spaces collapsed to underscores
// (generate_public_vdr_metrics.py). The key set is deliberately open — a new
// detector, including the VDR-CSO-FAV process-failure bucket, appears in the
// data without a frontend change — so unknown keys are labelled from the key
// itself rather than dropped.
const SOURCE_LABELS: Record<string, string> = {
  inspector: "AWS Inspector",
  aws_inspector: "AWS Inspector",
  securityhub: "AWS Security Hub",
  security_hub: "AWS Security Hub",
  cspm: "CSPM · cloud misconfiguration",
  pentest: "Penetration test",
  penetration_test: "Penetration test",
  external: "External scanner",
  external_scanner: "External scanner",
  sca: "SCA · dependency scan",
  osv: "SCA · dependency scan",
  sast: "SAST · code scan",
  bandit: "SAST · code scan",
  processfailure: "Detection process failure",
  process_failure: "Detection process failure",
  unattributed: "Unattributed",
  unknown: "Unattributed",
};

const SOURCE_KEY_COLORS: Record<string, string> = {
  inspector: INDIGO, aws_inspector: INDIGO,
  securityhub: INDIGO, security_hub: INDIGO,
  cspm: SIGNAL, pentest: AMBER, penetration_test: AMBER,
  external: ASH, external_scanner: ASH,
  sca: SIGNAL, osv: SIGNAL, sast: SIGNAL, bandit: SIGNAL,
  processfailure: RED, process_failure: RED,
  unattributed: FAINT, unknown: FAINT,
};

const normalizeSourceKey = (k: string) => String(k).trim().toLowerCase().replace(/[\s-]+/g, "_");
const isProcessFailureKey = (k: string) =>
  ["processfailure", "process_failure"].includes(normalizeSourceKey(k));
const sourceLabel = (k: string) =>
  SOURCE_LABELS[normalizeSourceKey(k)] ??
  String(k).replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

// Shared verdict → tag mapping. Every verdict the pipeline can emit has a
// branch here: pass/operational as readily as fail/missing, so a state that
// flips on the next run is rendered rather than falling through to a default.
const verdictStyle = (v?: string) => {
  const key = (v || "unknown").toLowerCase();
  if (["pass", "passing", "clean", "operational", "met"].includes(key))
    return { tag: "ok", label: key.toUpperCase() };
  if (["fail", "failing", "missing", "breached"].includes(key))
    return { tag: "red", label: key.toUpperCase() };
  if (["partial", "degraded", "warning"].includes(key))
    return { tag: "warn", label: key.toUpperCase() };
  return { tag: "vi", label: key.toUpperCase() };
};

const INDICATOR_LABELS: Record<string, string> = {
  aws_inspector: "AWS Inspector",
  security_hub: "AWS Security Hub (CSPM)",
  threat_intel: "Threat intelligence (KEV / EPSS)",
  reachability_assessor: "Reachability assessor",
  pentest_attestation: "Penetration test attestation",
  external_scanner: "External scanner",
};

const formatDay = (v?: string) => {
  if (!v) return null;
  const d = new Date(`${String(v).slice(0, 10)}T00:00:00Z`);
  return isNaN(d.getTime())
    ? String(v)
    : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
};

const mono: React.CSSProperties = { fontFamily: "var(--mono)" };

// --- Shared tooltip ---
const ChartTip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: "#0b1016", border: `1px solid ${LINE}`, borderRadius: 8, padding: "8px 12px", fontSize: 12, boxShadow: "0 12px 40px -16px #000" }}>
      <div style={{ ...mono, color: FAINT, fontSize: 10, letterSpacing: ".05em", marginBottom: 4 }}>{label}</div>
      {payload.map((p: any, i: number) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, color: INK }}>
          <span style={{ width: 8, height: 8, borderRadius: "50%", display: "inline-block", background: p.color }} />
          <span style={{ color: ASH }}>{p.name}:</span>
          <span style={{ ...mono, fontWeight: 600 }}>{typeof p.value === 'number' ? p.value.toLocaleString() : p.value}</span>
        </div>
      ))}
    </div>
  );
};

// --- Check icon ---
const Check = ({ ok }: { ok: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
    {ok ? (
      <><circle cx="8" cy="8" r="7" fill="#34E0C420" stroke={SIGNAL} strokeWidth="1.5" /><path d="M5 8l2 2 4-4" stroke={SIGNAL} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></>
    ) : (
      <><circle cx="8" cy="8" r="7" fill="#F2607A20" stroke={RED} strokeWidth="1.5" /><path d="M5.5 5.5l5 5M10.5 5.5l-5 5" stroke={RED} strokeWidth="1.5" strokeLinecap="round" /></>
    )}
  </svg>
);

// --- Delta arrow ---
const DeltaArrow = ({ value, suffix = "" }: { value: number; suffix?: string }) => {
  if (value === 0) return <span style={{ ...mono, color: FAINT, fontSize: 12 }}>-</span>;
  const isDown = value < 0;
  return (
    <span style={{ ...mono, fontSize: 12, fontWeight: 600, display: "flex", alignItems: "center", gap: 2, color: isDown ? SIGNAL : RED }}>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
        {isDown
          ? <path d="M5 7L1 3h8z" />
          : <path d="M5 3L1 7h8z" />}
      </svg>
      {Math.abs(value)}{suffix}
    </span>
  );
};

// --- Circular gauge ---
const RiskGauge = ({ label, value, max = 100 }: { label: string; value: number; max?: number }) => {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const color = pct === 0 ? SIGNAL : pct < 25 ? AMBER : pct < 50 ? AMBER : RED;
  const r = 36;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (circ * Math.min(pct, 100)) / 100;

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
      <svg width="90" height="90" viewBox="0 0 90 90">
        <circle cx="45" cy="45" r={r} fill="none" stroke={LINE} strokeWidth="6" />
        <circle cx="45" cy="45" r={r} fill="none" stroke={color} strokeWidth="6"
          strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={dashOffset}
          transform="rotate(-90 45 45)" style={{ transition: "stroke-dashoffset 0.6s ease" }} />
        <text x="45" y="42" textAnchor="middle" fill={color} fontSize="18" fontWeight="600" style={mono}>
          {pct.toFixed(0)}%
        </text>
        <text x="45" y="56" textAnchor="middle" fill={ASH} fontSize="9">rate</text>
      </svg>
      <span style={{ ...mono, fontSize: 10, letterSpacing: ".04em", color: ASH, textTransform: "uppercase" }}>{label}</span>
    </div>
  );
};

export default function VDRDashboard() {
  const [data, setData] = useState<any>(null);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [trendMode, setTrendMode] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [scanTableOpen, setScanTableOpen] = useState(false);
  const [attackSurfaceOpen, setAttackSurfaceOpen] = useState(false);

  useEffect(() => {
    const ts = Date.now();
    fetch(`${BASE_PATH}vdr_public_metrics.json?t=${ts}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => setData(d))
      .catch(console.error)
      .finally(() => setLoading(false));

    // The published VDR report carries the methodology text and the scan-source
    // list that the aggregate metrics file does not. Best effort: the dashboard
    // renders fully without it.
    fetch(`${BASE_PATH}reports/samples/vdr-report.json?t=${ts}`)
      .then(r => r.ok ? r.json() : null)
      .then(r => setReport(r))
      .catch(() => setReport(null));
  }, []);

  // Normalize: the JSON uses "total" in trends, component uses "total_vulnerabilities"
  const normalizeTrendEntry = (d: any) => ({
    ...d,
    total_vulnerabilities: d.total_vulnerabilities ?? d.total,
  });

  // Trends may be a flat array (current schema) or an object with daily/weekly/monthly buckets (legacy)
  const dailyTrends = useMemo(() => {
    if (!data?.trends) return [];
    if (Array.isArray(data.trends)) return data.trends;
    return data.trends.daily || [];
  }, [data]);

  // Derived trend data
  const trendData = useMemo(() => {
    if (!data?.trends) return [];
    if (trendMode === "daily") return dailyTrends.map(normalizeTrendEntry);
    if (trendMode === "weekly") {
      const weekly = !Array.isArray(data.trends) ? data.trends.weekly : null;
      if (weekly?.length) {
        return weekly.map((w: any) => normalizeTrendEntry({
          date: w.week_start ?? w.date,
          total_vulnerabilities: w.avg_total ?? w.total,
          active_count: w.avg_active ?? w.active,
        }));
      }
      // Aggregate daily into weekly buckets
      const grouped: Record<string, number[]> = {};
      dailyTrends.forEach((d: any) => {
        const date = new Date(d.date + "T00:00:00");
        const day = date.getDay();
        const monday = new Date(date);
        monday.setDate(date.getDate() - ((day + 6) % 7));
        const key = monday.toISOString().slice(0, 10);
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(d.total ?? d.total_vulnerabilities);
      });
      return Object.entries(grouped).map(([week, vals]) => ({
        date: week,
        total_vulnerabilities: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
      }));
    }
    // monthly — use monthly array if available, else aggregate from daily
    const monthly = !Array.isArray(data.trends) ? data.trends.monthly : null;
    if (monthly?.length) {
      return monthly.map(normalizeTrendEntry);
    }
    const grouped: Record<string, number[]> = {};
    dailyTrends.forEach((d: any) => {
      const m = d.date.slice(0, 7);
      if (!grouped[m]) grouped[m] = [];
      grouped[m].push(d.total ?? d.total_vulnerabilities);
    });
    return Object.entries(grouped).map(([month, vals]) => ({
      date: month,
      total_vulnerabilities: Math.round(vals.reduce((a: number, b: number) => a + b, 0) / vals.length),
    }));
  }, [data, trendMode, dailyTrends]);

  // Severity donut data — supports data.severity_distribution, data.snapshot.severity, and data.risk.severity
  const sevDonut = useMemo(() => {
    const sev = data?.risk?.severity_assessed ?? data?.severity_distribution ?? data?.snapshot?.severity ?? data?.risk?.severity;
    if (!sev) return [];
    return Object.entries(sev)
      .filter(([, v]) => (v as number) > 0)
      .map(([name, value]) => ({ name, value: value as number, fill: SEV_COLORS[name] || FAINT }));
  }, [data]);

  // N-rating bar data — supports data.n_rating_distribution, data.snapshot.n_ratings, and data.risk.n_ratings
  const nRatingData = useMemo(() => {
    const nr = data?.n_rating_distribution ?? data?.snapshot?.n_ratings ?? data?.risk?.n_ratings;
    if (!nr) return [];
    return Object.entries(nr).map(([name, value]) => ({
      name, value: value as number
    }));
  }, [data]);

  // Detection sources bar data — supports both {name: {count: N}} and {name: N}
  // formats. Every key present in the data is rendered, including ones this
  // component has never seen; sorted by count so the breakdown reads at a glance.
  const sourceBarData = useMemo(() => {
    const ds = data?.detection_sources ?? data?.snapshot?.detection_sources;
    if (!ds) return [];
    return Object.entries(ds)
      .map(([key, info]: [string, any]) => {
        const count = typeof info === "number" ? info : (info?.count ?? 0);
        return {
          key,
          name: sourceLabel(key),
          count,
          color: SOURCE_KEY_COLORS[normalizeSourceKey(key)] || SOURCE_COLORS[sourceLabel(key)] || ASH,
          processFailure: isProcessFailureKey(key),
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [data]);

  const sourceTotal = useMemo(
    () => sourceBarData.reduce((sum: number, s: any) => sum + (s.count || 0), 0),
    [sourceBarData]
  );

  const processFailureCount = useMemo(
    () => sourceBarData.filter((s: any) => s.processFailure).reduce((sum: number, s: any) => sum + s.count, 0),
    [sourceBarData]
  );

  // Peak value for trend annotation
  const trendPeak = useMemo(() => {
    if (!dailyTrends.length) return 0;
    return Math.max(...dailyTrends.map((d: any) => d.total_vulnerabilities ?? d.total ?? 0));
  }, [dailyTrends]);

  // Largest step-up in the daily series. A jump of this size is a detection-scope
  // change (a new source entering the register), not a change in exposure, and
  // VER-RPT-PER frames each report as summarising activity since the previous one
  // — so the step is annotated where it happened and prior points are left as
  // published rather than backfilled.
  const scopeSteps = useMemo(() => {
    if (dailyTrends.length < 2) return [] as { date: string; from: number; to: number; pct: number }[];
    const totalAt = (d: any) => d?.total_vulnerabilities ?? d?.total ?? 0;
    const steps: { date: string; from: number; to: number; pct: number }[] = [];
    for (let i = 1; i < dailyTrends.length; i++) {
      const from = totalAt(dailyTrends[i - 1]);
      const to = totalAt(dailyTrends[i]);
      const delta = to - from;
      if (delta <= 0 || from <= 0) continue;
      // Both thresholds: a large relative jump that is also material in absolute
      // terms, so small-register noise (2 → 4) is not flagged as a scope change.
      if ((delta / from) * 100 < 50 || delta < 10) continue;
      steps.push({ date: dailyTrends[i].date, from, to, pct: (delta / from) * 100 });
    }
    return steps;
  }, [dailyTrends]);

  const formatDate = (v: string) => {
    if (v.length === 7) {
      const [, m] = v.split("-");
      return ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][parseInt(m, 10) - 1];
    }
    const d = new Date(v + "T00:00:00");
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };

  if (loading) {
    return (
      <div className="wrap" style={{ padding: "80px 32px" }}>
        <div className="mono" style={{ color: ASH }}>Loading VDR metrics…</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="wrap" style={{ padding: "80px 32px" }}>
        <div className="mono" style={{ color: ASH }}>VDR metrics not available</div>
      </div>
    );
  }

  // Build kpi from data.kpi (legacy), data.snapshot, or the current flatter schema (data.risk, data.compliance)
  const snap = data.snapshot || {};
  const risk = data.risk || {};
  const compliance = data.compliance || {};
  const kpi = data.kpi || {
    total_vulnerabilities: snap.total_vulnerabilities ?? 0,
    critical_count: snap.critical_findings ?? risk.critical ?? risk.severity_assessed?.CRITICAL ?? risk.severity?.CRITICAL ?? snap.severity?.CRITICAL ?? 0,
    lev_count: snap.lev_count ?? risk.lev_count ?? 0,
    irv_count: snap.irv_count ?? risk.irv_count ?? 0,
    kev_count: snap.kev_matches ?? risk.kev_matches ?? 0,
    compliance_rate: snap.compliance_rate ?? compliance.rate ?? 0,
    unique_cves: snap.unique_cves ?? 0,
  };
  const env = data.environment;
  // Normalize attack surface field names: current schema uses short names (nodes, edges, paths, blast_radius)
  const atkRaw = data.attack_surface;
  const atk = atkRaw ? {
    total_attack_paths: atkRaw.total_attack_paths ?? atkRaw.paths ?? 0,
    critical_attack_paths: atkRaw.critical_attack_paths ?? atkRaw.critical_paths ?? 0,
    exploitable_paths: atkRaw.exploitable_paths ?? 0,
    blast_radius_score: atkRaw.blast_radius_score ?? atkRaw.blast_radius ?? 0,
    graph_node_count: atkRaw.graph_node_count ?? atkRaw.nodes ?? 0,
    graph_edge_count: atkRaw.graph_edge_count ?? atkRaw.edges ?? 0,
    avg_path_risk_score: atkRaw.avg_path_risk_score ?? null,
  } : null;
  const posture = data.security_posture ?? (data.posture ? {
    posture_score: data.posture.posture_score ?? data.posture.score,
    overall_rating: data.posture.overall_rating ?? data.posture.rating,
  } : null);
  const meta = data.metadata || {};
  const vdrAcceptance = data.vdr_acceptance;
  const vdrOutcome = data.vdr_outcome;
  const hasDeltas = !!(data.kpi?.delta_7d || data.kpi?.delta_30d || data.deltas);
  const hasDetectionSources = sourceBarData.length > 0;

  // Scan-source detail: the aggregate metrics file does not carry it, the
  // published VDR report does. Either source is accepted.
  const scanSources = Array.isArray(data.scan_sources) && data.scan_sources.length > 0
    ? data.scan_sources
    : (report?.scan_summary?.scan_sources ?? []);
  const hasScanSources = scanSources.length > 0;
  const methodology = report?.methodology ?? null;

  // CSPM: cloud-misconfiguration findings. Two different populations share this
  // block and must not be conflated:
  //   • cspm.total is the raw count Security Hub reported (583 at time of
  //     writing) — the pre-aggregation source volume.
  //   • detection_sources.cspm is how many records actually entered the register
  //     (51), which is the number counted_in_total is true of.
  // Publishing the raw count as "included in the 112" would assert that 583
  // findings sit inside a 112-record register. The in-register count leads, the
  // raw volume is shown as context, and neither is ever added to the total.
  const cspm = data.cspm ?? null;
  const cspmRawTotal = cspm?.total ?? null;
  const cspmInRegister = sourceBarData.find((s: any) => normalizeSourceKey(s.key) === "cspm")?.count ?? null;
  // Only claim inclusion for a figure that can actually be inside the register.
  const cspmCounted = cspm?.counted_in_total === true &&
    (cspmInRegister != null || (cspmRawTotal != null && cspmRawTotal <= kpi.total_vulnerabilities));
  const cspmHeadline = cspmInRegister ?? cspmRawTotal ?? 0;
  const cspmRawDiffers = cspmRawTotal != null && cspmInRegister != null && cspmRawTotal !== cspmInRegister;
  const cspmSeverity: [string, number][] = cspm?.by_severity
    ? (["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"] as const)
      .map((b) => [b, cspm.by_severity[b] ?? 0] as [string, number])
      .filter(([, v]) => v > 0)
    : [];
  const cspmSeveritySum = cspmSeverity.reduce((t, [, v]) => t + v, 0);

  // Compliance verdict. The pipeline publishes its own FRR-CVM-04 status and a
  // Mode 2 target; the site must not substitute a stricter bar of its own. At
  // 99.11% against a 95% target, testing `rate >= 100` published NON-COMPLIANT
  // on the same page that showed an overall PASS, a passing Mode 2 ("all
  // output-rate targets met") and a published status of COMPLIANT.
  const complianceStatusPublished = typeof compliance.frr_cvm_04 === "string" && compliance.frr_cvm_04 !== "UNKNOWN"
    ? compliance.frr_cvm_04.replace(/_/g, "-").toUpperCase()
    : null;
  const complianceTarget = vdrOutcome?.mode_2_output_rate?.metrics?.remediation_target_pct ?? null;
  const complianceMet = complianceStatusPublished
    ? complianceStatusPublished === "COMPLIANT"
    : complianceTarget != null
      ? kpi.compliance_rate >= complianceTarget
      : kpi.compliance_rate >= 100;
  const complianceLabel = complianceStatusPublished ?? (complianceMet ? "COMPLIANT" : "NON-COMPLIANT");
  const complianceTag = complianceMet ? "ok" : "red";
  const complianceCounts = typeof compliance.compliant === "number" && typeof compliance.non_compliant === "number"
    ? `${compliance.compliant.toLocaleString()} of ${(compliance.compliant + compliance.non_compliant).toLocaleString()} findings within their SLA window`
    : null;

  // Mode 1 capability indicators — the detection capabilities the register
  // depends on, including the penetration-test attestation.
  const capability = vdrOutcome?.mode_1_capability ?? null;
  const indicators: [string, any][] = capability?.indicators
    ? Object.entries(capability.indicators)
    : [];
  const attestation = capability?.indicators?.pentest_attestation ?? null;
  // The assessor is named in the published report's scan-source list; the
  // aggregate metrics only carry the verdict and the currency date.
  const pentestSource = scanSources.find((s: any) =>
    String(s?.scan_type || "").toLowerCase().includes("penetration") ||
    String(s?.source_name || "").toLowerCase().includes("penetration test")
  );
  const attestationThrough = attestation?.current_through ?? null;
  const attestationLetters = attestation?.attestation_letters ?? attestation?.letters ?? null;

  // Build deltas from either kpi.delta_7d (legacy) or data.deltas.vs_7d (current)
  const zeroDelta = { total: 0, critical: 0, lev: 0, irv: 0, compliance: 0, unique_cves: 0 };
  const buildDelta = (src: any) => {
    if (!src) return zeroDelta;
    // If src already has flat numeric fields (legacy format), use directly
    if (typeof src.total === "number" && !src.total?.change) return src;
    // Current schema: each field is { change: N, ... }
    return {
      total: src.total?.change ?? 0,
      critical: src.critical?.change ?? 0,
      lev: src.lev?.change ?? 0,
      irv: src.irv?.change ?? 0,
      compliance: src.compliance?.change ?? src.compliance_rate?.change ?? 0,
      unique_cves: src.unique_cves?.change ?? 0,
    };
  };
  const d7 = kpi.delta_7d ?? buildDelta(data.deltas?.vs_7d);
  const d30 = kpi.delta_30d ?? buildDelta(data.deltas?.vs_30d);

  // Severity counters for the four .vbox tiles (critical/high/medium/low).
  // VDR-assessed (post-contextual-scoring) is the authoritative headline; fall
  // back to legacy risk.severity. The raw scanner severity is shown separately.
  const sevSource = data?.risk?.severity_assessed ?? data?.severity_distribution ?? data?.snapshot?.severity ?? data?.risk?.severity ?? {};
  const sevOriginal = data?.risk?.severity_original ?? null;
  const sevNote = data?.risk?.severity_note ?? null;
  const ORIG_BUCKETS = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];
  const sevCounts: { label: string; value: number }[] = [
    { label: "Critical", value: sevSource.CRITICAL ?? kpi.critical_count ?? 0 },
    { label: "High", value: sevSource.HIGH ?? 0 },
    { label: "Medium", value: sevSource.MEDIUM ?? 0 },
    { label: "Low", value: sevSource.LOW ?? 0 },
  ];

  return (
    <div className="wrap" style={{ padding: "32px 32px 60px" }}>

      {/* ── Header ── */}
      <div className="kick">FRR-VDR / FRR-VER · COORDINATED DISCLOSURE · PUBLIC</div>
      <h1 className="big">Vulnerability <span className="g">data</span></h1>
      <p className="lede">
        FedRAMP 20x Vulnerability Detection &amp; Response — aggregate finding counts streamed openly. No sensitive data.
        {posture && (
          <> Security score <span className="mono" style={{ color: INDIGO }}>{posture.posture_score}/10</span> · <span className="mono" style={{ color: SIGNAL }}>{posture.overall_rating}</span>.</>
        )}
      </p>

      {/* ──────────────────────────────────────────────
          SEVERITY BREAKDOWN — VDR-assessed (authoritative) headline tiles,
          with the original scanner severity as a muted comparison row
         ────────────────────────────────────────────── */}
      <div style={{ display: "flex", alignItems: "center", gap: 9, margin: "0 0 9px" }}>
        <span className="mono" style={{ fontSize: 10, letterSpacing: ".06em", textTransform: "uppercase", color: SIGNAL }}>
          VDR-Assessed
        </span>
        <span className="tag ok" style={{ fontSize: 9 }}>AUTHORITATIVE</span>
      </div>
      <div className="g4" style={{ marginBottom: sevOriginal ? 10 : 14 }}>
        {sevCounts.map((s, i) => {
          const cls = s.value === 0 ? "z" : i === 0 ? "r" : "h";
          return (
            <div className="vbox" key={i}>
              {s.value === 0 && <div className="glow" />}
              <div className={`big ${cls}`} style={mono}>{s.value}</div>
              <div className="lab">{s.label} · open</div>
            </div>
          );
        })}
      </div>

      {sevOriginal && (
        <div className="panel" style={{ marginBottom: sevNote ? 8 : 14, padding: "12px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="mono" style={{ fontSize: 10, letterSpacing: ".06em", textTransform: "uppercase", color: ASH }}>
              Original scanner
            </span>
            <span className="mono" style={{ fontSize: 9, letterSpacing: ".04em", textTransform: "uppercase", color: FAINT }}>
              pre-assessment
            </span>
            <div style={{ display: "flex", gap: 18, marginLeft: "auto", flexWrap: "wrap" }}>
              {ORIG_BUCKETS.map((b) => (
                <span key={b} className="mono" style={{ fontSize: 12, color: ASH }}>
                  {b.charAt(0) + b.slice(1).toLowerCase()}{" "}
                  <span style={{ color: (sevOriginal[b] ?? 0) > 0 ? INDIGO : FAINT, fontWeight: 600 }}>{sevOriginal[b] ?? 0}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {sevNote && (
        <p className="mono" style={{ fontSize: 11, color: FAINT, lineHeight: 1.6, margin: "0 0 16px" }}>
          {sevNote}
        </p>
      )}

      {/* ──────────────────────────────────────────────
          POSTURE + ATTACK SURFACE — two panels
         ────────────────────────────────────────────── */}
      <div className="g2">
        {/* Posture */}
        <div className="panel">
          <div className="ph"><h4>Posture</h4><span className="map">VER-EVA · {complianceMet ? "COMPLIANT" : "REVIEW"}</span></div>
          {[
            { l: "Security posture", v: posture ? `${posture.overall_rating} · ${posture.posture_score}` : "—", t: "ok" },
            { l: "Active / accepted", v: `${vdrAcceptance?.active ?? 0} active · ${vdrAcceptance?.accepted ?? 0} accepted`, t: "ok" },
            { l: "KEV matches", v: `${kpi.kev_count}`, t: kpi.kev_count > 0 ? "red" : "ok" },
            { l: "LEV / IRV", v: `${kpi.lev_count} LEV · ${kpi.irv_count} IRV`, t: (kpi.lev_count > 0 || kpi.irv_count > 0) ? "warn" : "ok" },
            { l: "Unique CVEs", v: `${kpi.unique_cves}`, t: "vi" },
          ].map((r, i) => (
            <div className="row" key={i}>
              <span className="svc" style={{ fontSize: 13 }}>{r.l}</span>
              <span className="mono" style={{ marginLeft: "auto" }}>{r.v}</span>
              <span style={{ marginLeft: 12 }}><span className={`tag ${r.t}`}>●</span></span>
            </div>
          ))}
        </div>

        {/* Attack surface */}
        <div className="panel">
          <div className="ph"><h4>Attack surface</h4><span className="map">graph analysis</span></div>
          {atk ? (
            [
              { l: "Nodes", v: atk.graph_node_count.toLocaleString() },
              { l: "Edges", v: (atk.graph_edge_count ?? 0).toLocaleString() },
              { l: "Paths", v: `${atk.total_attack_paths}` },
              { l: "Critical paths", v: `${atk.critical_attack_paths}` },
              { l: "Blast radius", v: atk.blast_radius_score.toFixed(1) },
            ].map((r, i) => (
              <div className="row" key={i}>
                <span className="svc" style={{ fontSize: 13 }}>{r.l}</span>
                <span className="mono" style={{ marginLeft: "auto", color: INK }}>{r.v}</span>
              </div>
            ))
          ) : (
            <div className="row"><span className="mono" style={{ color: ASH }}>No attack-surface data</span></div>
          )}
        </div>
      </div>

      {/* ──────────────────────────────────────────────
          OPERATIONAL STATUS — KPI tiles + verdict
         ────────────────────────────────────────────── */}
      {vdrOutcome && (() => {
        const overall = verdictStyle(vdrOutcome.overall_verdict);
        const m2 = vdrOutcome.mode_2_output_rate;
        const m3 = vdrOutcome.mode_3_critical_override;
        const m2Metrics = m2?.metrics || {};
        const remRate = m2Metrics.remediation_rate_pct;
        const remTarget = m2Metrics.remediation_target_pct;
        const breachCount = Array.isArray(m3?.breaches) ? m3.breaches.length : 0;
        const remOk = typeof remRate === "number" && remRate >= (remTarget ?? 0);
        const remAccent = typeof remRate !== "number" ? "" : remOk ? "s" : "a";
        const tiles: { label: string; value: React.ReactNode; sub?: React.ReactNode; accent: string }[] = [];
        if (typeof remRate === "number") {
          tiles.push({
            label: "Remediation Rate",
            value: `${remRate}%`,
            sub: typeof remTarget === "number" ? `${remTarget}% target` : undefined,
            accent: remAccent,
          });
        }
        if (m2Metrics.oldest_active_critical_days != null) {
          tiles.push({
            label: "Oldest Active Critical",
            value: m2Metrics.oldest_active_critical_days,
            sub: "days",
            accent: "",
          });
        }
        tiles.push({
          label: "Critical SLA Breaches",
          value: breachCount,
          sub: breachCount === 1 ? "breach" : "breaches",
          accent: breachCount > 0 ? "a" : "s",
        });
        const overdue = (m2Metrics.active_n5_overdue ?? 0) + (m2Metrics.active_n4_overdue ?? 0);
        if (typeof m2Metrics.active_n5_overdue === "number" || typeof m2Metrics.active_n4_overdue === "number") {
          tiles.push({
            label: "Overdue Items",
            value: overdue,
            sub: "high & critical",
            accent: overdue > 0 ? "a" : "s",
          });
        }
        return (
          <>
            <h3 className="sec">Operational status · <span className={`tag ${overall.tag}`} style={{ marginLeft: 6 }}>{overall.label}</span></h3>
            <div className="g4">
              {tiles.map((t, i) => (
                <div className="kpi" key={i}>
                  <div className={`v ${t.accent}`}>{t.value}</div>
                  <div className="l">{t.label}</div>
                  {t.sub && <div className="sub">{t.sub}</div>}
                </div>
              ))}
            </div>
            {/* The three modes behind the overall verdict, each rendered from its
                own published verdict rather than inferred from the headline. */}
            <div className="panel" style={{ marginTop: 12 }}>
              {[
                { l: "Mode 1 · detection capability", v: capability?.verdict, n: capability ? `${indicators.length} indicators` : null },
                { l: "Mode 2 · output rate", v: m2?.verdict, n: m2?.explanation },
                { l: "Mode 3 · critical override", v: m3?.verdict, n: breachCount === 0 ? "No SLA breaches" : `${breachCount} SLA ${breachCount === 1 ? "breach" : "breaches"}` },
              ].filter(r => r.v).map((r, i) => {
                const s = verdictStyle(r.v);
                return (
                  <div className="row" key={i}>
                    <span className="svc" style={{ fontSize: 13 }}>{r.l}</span>
                    {r.n && <span className="mono" style={{ marginLeft: 16, color: FAINT, fontSize: 11 }}>{r.n}</span>}
                    <span style={{ marginLeft: "auto" }}><span className={`tag ${s.tag}`}>{s.label}</span></span>
                  </div>
                );
              })}
            </div>
          </>
        );
      })()}

      {/* ──────────────────────────────────────────────
          DETECTION CAPABILITY — Mode 1 indicators + pentest attestation
         ────────────────────────────────────────────── */}
      {capability && (
        <>
          <h3 className="sec">
            Detection capability
            <span className={`tag ${verdictStyle(capability.verdict).tag}`} style={{ marginLeft: 10 }}>
              {verdictStyle(capability.verdict).label}
            </span>
          </h3>
          <div className="g2">
            <div className="panel">
              <div className="ph"><h4>Capability indicators</h4><span className="map">VDR Mode 1</span></div>
              {indicators.map(([key, ind]: [string, any]) => {
                const s = verdictStyle(ind?.verdict);
                return (
                  <div className="row" key={key} style={{ alignItems: "flex-start" }}>
                    <span style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                      <span className="svc" style={{ fontSize: 13 }}>{INDICATOR_LABELS[key] ?? sourceLabel(key)}</span>
                      {ind?.note && (
                        <span className="mono" style={{ fontSize: 11, color: FAINT, lineHeight: 1.5 }}>{ind.note}</span>
                      )}
                    </span>
                    <span style={{ marginLeft: "auto", paddingLeft: 12 }}>
                      <span className={`tag ${s.tag}`}>{s.label}</span>
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Attestation card — renders whichever state the pipeline publishes:
                operational with a currency date, degraded when the letter has
                aged out, or missing when no evidence is on file. */}
            <div className="panel">
              <div className="ph">
                <h4>Independent penetration test</h4>
                <span className="map">VER-RPT-HLO</span>
              </div>
              {attestation ? (
                <div style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <Check ok={verdictStyle(attestation.verdict).tag === "ok"} />
                    <span className={`tag ${verdictStyle(attestation.verdict).tag}`}>
                      {verdictStyle(attestation.verdict).label}
                    </span>
                    {attestationThrough && (
                      <span className="mono" style={{ fontSize: 12, color: INK }}>
                        current through {formatDay(attestationThrough)}
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {pentestSource?.source_name && (
                      <div className="mono" style={{ fontSize: 12, color: ASH }}>
                        Assessor <span style={{ color: INK }}>{pentestSource.source_name.replace(/\s+penetration test$/i, "")}</span>
                        {pentestSource.scan_type && (
                          <span style={{ color: FAINT }}> · {String(pentestSource.scan_type).replace(/_/g, " ")}</span>
                        )}
                      </div>
                    )}
                    {attestationLetters != null && (
                      <div className="mono" style={{ fontSize: 12, color: ASH }}>
                        Attestation letters on file <span style={{ color: INK }}>{attestationLetters}</span>
                      </div>
                    )}
                    {attestation.note && (
                      <div className="mono" style={{ fontSize: 11, color: FAINT, lineHeight: 1.6 }}>{attestation.note}</div>
                    )}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: FAINT, lineHeight: 1.6 }}>
                    Penetration-test findings are ingested into the same register as scanner
                    findings and are attributed to the <span style={{ color: ASH }}>Penetration test</span> detection source below.
                  </div>
                </div>
              ) : (
                <div className="row">
                  <span className="mono" style={{ color: ASH }}>No attestation indicator published</span>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* ──────────────────────────────────────────────
          VDR ACCEPTANCE
         ────────────────────────────────────────────── */}
      {vdrAcceptance && (
        <>
          <h3 className="sec">VDR acceptance · SLA window</h3>
          <div className="g3">
            <div className="kpi"><div className="v">{vdrAcceptance.threshold_days ?? 0}d</div><div className="l">Threshold</div></div>
            <div className="kpi"><div className="v s">{vdrAcceptance.accepted ?? 0}</div><div className="l">Accepted</div></div>
            <div className="kpi"><div className="v a">{vdrAcceptance.active ?? 0}</div><div className="l">Active</div></div>
          </div>
        </>
      )}

      {/* ──────────────────────────────────────────────
          TREND CHART — full-width line chart with toggle
         ────────────────────────────────────────────── */}
      <h3 className="sec">Remediation trend</h3>
      <div className="panel">
        <div className="ph">
          <h4>
            Peak <span className="mono" style={{ color: ASH }}>{trendPeak.toLocaleString()}</span>
            <span className="mono" style={{ color: FAINT, margin: "0 8px" }}>→</span>
            Current <span className="mono" style={{ color: SIGNAL }}>{kpi.total_vulnerabilities}</span>
          </h4>
          <div className="seg">
            {(["daily", "weekly", "monthly"] as const).map(m => (
              <button key={m} className={trendMode === m ? "on" : ""} onClick={() => setTrendMode(m)}>
                {m.charAt(0).toUpperCase() + m.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <div style={{ padding: "16px 12px 8px" }}>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={trendData}>
              <defs>
                <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={SIGNAL} stopOpacity={0.15} />
                  <stop offset="100%" stopColor={SIGNAL} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={LINE} strokeDasharray="3 3" />
              <XAxis dataKey="date" tick={{ fill: ASH, fontSize: 9 }} axisLine={false} tickLine={false} tickFormatter={formatDate} interval="preserveStartEnd" />
              <YAxis tick={{ fill: ASH, fontSize: 10 }} axisLine={false} tickLine={false} domain={["dataMin - 20", "dataMax + 20"]} />
              <Tooltip content={<ChartTip />} />
              {trendMode === "daily" && scopeSteps.map((s, i) => (
                <ReferenceLine
                  key={i}
                  x={s.date}
                  stroke={AMBER}
                  strokeDasharray="4 4"
                  label={{ value: "scope change", position: "insideTopRight", fill: AMBER, fontSize: 10 }}
                />
              ))}
              <Line type="monotone" dataKey="total_vulnerabilities" name="Total" stroke={SIGNAL} strokeWidth={2} dot={trendMode !== "daily" ? { r: 3, fill: SIGNAL, stroke: RAISE, strokeWidth: 2 } : false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        {/* Scope-change annotation. The step is a widening of what is detected,
            not a deterioration in posture, and it is marked in place: VER-RPT-PER
            frames each report as summarising activity since the previous one, so
            already-published points are never restated. */}
        {scopeSteps.length > 0 && (
          <div style={{ borderTop: `1px solid ${LINE}`, padding: "14px 20px", display: "flex", gap: 10, alignItems: "flex-start" }}>
            <span className="tag warn" style={{ flexShrink: 0 }}>SCOPE CHANGE</span>
            <span className="mono" style={{ fontSize: 11, color: ASH, lineHeight: 1.7 }}>
              {scopeSteps.map((s, i) => (
                <span key={i}>
                  {i > 0 && " "}
                  {formatDay(s.date)}: {s.from} → {s.to} findings (+{Math.round(s.pct)}%).
                </span>
              ))}{" "}
              {hasDetectionSources
                ? "Steps of this size reflect new detection sources entering the register — penetration-test and cloud-misconfiguration findings are now ingested alongside scanner findings — rather than a change in exposure. See the detection-source breakdown below."
                : "Steps of this size reflect a change in what is detected rather than a change in exposure."}{" "}
              Earlier points are left exactly as published; per VER-RPT-PER each report summarises activity since the previous one, so history is annotated, not restated.
            </span>
          </div>
        )}
      </div>

      {/* ──────────────────────────────────────────────
          SEVERITY DONUT + N-RATING BAR (side-by-side)
         ────────────────────────────────────────────── */}
      <div className="g2" style={{ marginTop: 12 }}>
        {/* Severity Donut */}
        <div className="panel">
          <div className="ph"><h4>Severity distribution</h4><span className="map">open findings</span></div>
          <div style={{ display: "flex", alignItems: "center", gap: 24, padding: "18px 20px" }}>
            <div style={{ width: 140, height: 140, flexShrink: 0 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={sevDonut} dataKey="value" cx="50%" cy="50%" innerRadius={40} outerRadius={60} paddingAngle={2} strokeWidth={0}>
                    {sevDonut.map((e: any, i: number) => <Cell key={i} fill={e.fill} />)}
                  </Pie>
                  <Tooltip content={<ChartTip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
              {sevDonut.map((s: any, i: number) => (
                <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ width: 9, height: 9, borderRadius: "50%", display: "inline-block", background: s.fill }} />
                    <span style={{ fontSize: 13, color: ASH }}>{s.name}</span>
                  </span>
                  <span className="mono" style={{ color: INK }}>{s.value}</span>
                </div>
              ))}
              {sevDonut.length === 0 && <div className="mono" style={{ color: SIGNAL }}>No vulnerabilities</div>}
            </div>
          </div>
        </div>

        {/* N-Rating Bar */}
        <div className="panel">
          <div className="ph"><h4>N-rating distribution</h4><span className="map">potential agency impact</span></div>
          <div style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
            {nRatingData.map((n: any, i: number) => {
              const total = kpi.total_vulnerabilities || 1;
              const pct = (n.value / total) * 100;
              // N5 is the most severe tier and N1 the least, so the scale runs
              // red at N5 down to teal at N1.
              const nColors: Record<string, string> = { N5: RED, N4: AMBER, N3: AMBER, N2: INDIGO, N1: SIGNAL, unrated: FAINT };
              const nMeaning: Record<string, string> = {
                N5: "catastrophic", N4: "serious", N3: "moderate",
                N2: "limited", N1: "minimal", unrated: "not yet rated",
              };
              return (
                <div key={i}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                    <span style={{ fontSize: 13, color: ASH }}>
                      {n.name}
                      {nMeaning[n.name] && (
                        <span className="mono" style={{ fontSize: 10, color: FAINT, marginLeft: 8 }}>{nMeaning[n.name]}</span>
                      )}
                    </span>
                    <span className="mono" style={{ color: INK }}>{n.value}</span>
                  </div>
                  <div style={{ height: 8, borderRadius: 4, background: "#0A0E13", overflow: "hidden" }}>
                    <div style={{ height: "100%", borderRadius: 4, transition: "width .5s", width: `${Math.max(pct, n.value > 0 ? 2 : 0)}%`, background: nColors[n.name] || FAINT }} />
                  </div>
                </div>
              );
            })}
            <div className="mono" style={{ fontSize: 11, color: FAINT, lineHeight: 1.7, marginTop: 4 }}>
              Ratings express potential agency impact under VER-EVA-EFA — severity and data
              sensitivity together with exploitability, internet reachability and known-threat
              status — not scanner severity alone.
            </div>
          </div>
        </div>
      </div>

      {/* ──────────────────────────────────────────────
          DETECTION SOURCES — attribution of every finding in the register
         ────────────────────────────────────────────── */}
      {hasDetectionSources && (
      <>
        <h3 className="sec">Detection sources · what found each finding</h3>
        <div className="panel">
          <div className="ph">
            <h4>Attribution</h4>
            <span className="map">VER-RPT-VDT · VER-RPT-HLO</span>
          </div>
          <div style={{ padding: "18px 12px 8px" }}>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={sourceBarData} barCategoryGap="16%">
                <CartesianGrid stroke={LINE} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: ASH, fontSize: 10 }} axisLine={false} tickLine={false} angle={-20} textAnchor="end" height={70} interval={0} />
                <YAxis tick={{ fill: FAINT, fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTip />} />
                <Bar dataKey="count" name="Findings" radius={[4, 4, 0, 0]}>
                  {sourceBarData.map((e: any, i: number) => <Cell key={i} fill={e.color} fillOpacity={e.count > 0 ? 1 : 0.25} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 12 }}>
              {sourceBarData.map((s: any, i: number) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, display: "inline-block", background: s.color, opacity: s.count > 0 ? 1 : 0.3 }} />
                  <span style={{ color: s.count > 0 ? ASH : FAINT }}>{s.name}</span>
                  <span className="mono" style={{ color: INK }}>{s.count}</span>
                </div>
              ))}
            </div>
          </div>
          {/* Reconciliation: the breakdown accounts for the headline total
              exactly. If a future payload ever disagrees, say so rather than
              publishing two numbers that quietly contradict each other. */}
          <div className="row" style={{ borderTop: `1px solid ${LINE}` }}>
            <span className="svc" style={{ fontSize: 13 }}>Sum of sources</span>
            <span className="mono" style={{ marginLeft: "auto", color: INK }}>
              {sourceBarData.map((s: any) => s.count).join(" + ")} = {sourceTotal.toLocaleString()}
            </span>
            <span style={{ marginLeft: 12 }}>
              <span className={`tag ${sourceTotal === kpi.total_vulnerabilities ? "ok" : "warn"}`}>
                {sourceTotal === kpi.total_vulnerabilities
                  ? `MATCHES REGISTER TOTAL (${kpi.total_vulnerabilities})`
                  : `REGISTER TOTAL ${kpi.total_vulnerabilities}`}
              </span>
            </span>
          </div>
          <div style={{ padding: "14px 20px" }}>
            <p className="mono" style={{ fontSize: 11, color: FAINT, lineHeight: 1.7, margin: 0 }}>
              Every finding in the register is attributed to the source that detected it, so a
              change in the headline total can be read for what it is. Growth driven by a new
              source — an independent penetration test, or cloud-misconfiguration findings from
              continuous control testing — is an expansion of detection coverage, not a rise in
              exposure.
            </p>
          </div>
          {/* VDR-CSO-FAV: a failed, degraded or disabled detection source is
              itself tracked as a vulnerability. When that bucket is non-empty the
              register contains findings about our own tooling — deliberate
              transparency, and it should read that way. */}
          {processFailureCount > 0 && (
            <div style={{ borderTop: `1px solid ${LINE}`, padding: "14px 20px", display: "flex", gap: 10, alignItems: "flex-start" }}>
              <span className="tag warn" style={{ flexShrink: 0 }}>DETECTION PROCESS</span>
              <span className="mono" style={{ fontSize: 11, color: ASH, lineHeight: 1.7 }}>
                {processFailureCount} {processFailureCount === 1 ? "finding is" : "findings are"} about our own
                detection tooling rather than the service. CR26 (VDR-CSO-FAV) requires a failed, degraded or
                disabled detection source to be treated as a vulnerability and tracked to remediation like any
                other, so these are published here by design — not a defect in this report.
              </span>
            </div>
          )}
        </div>
      </>
      )}

      {/* ──────────────────────────────────────────────
          CSPM — severity view of a SUBSET of the register, never an addition
         ────────────────────────────────────────────── */}
      {cspm && (
      <>
        <h3 className="sec">
          Cloud misconfiguration (CSPM)
          <span className={`tag ${cspmCounted ? "ok" : "vi"}`} style={{ marginLeft: 10 }}>
            {cspmCounted ? "INCLUDED IN REGISTER TOTAL" : "REPORTED SEPARATELY"}
          </span>
        </h3>
        <div className="panel">
          <div className="ph">
            <h4>
              {cspmHeadline.toLocaleString()} {cspmInRegister != null ? "records in the register" : "findings"}
              {cspmCounted && (
                <span className="mono" style={{ color: ASH, fontWeight: 400, marginLeft: 8 }}>
                  of the {kpi.total_vulnerabilities.toLocaleString()} total
                </span>
              )}
            </h4>
            <span className="map">VDR-CSO-DET</span>
          </div>
          {cspmRawDiffers && (
            <div className="row">
              <span className="svc" style={{ fontSize: 13 }}>Reported by AWS Security Hub</span>
              <span className="mono" style={{ marginLeft: "auto", color: INK }}>{cspmRawTotal!.toLocaleString()} findings</span>
            </div>
          )}
          {cspmSeverity.map(([bucket, count]) => (
            <div className="row" key={bucket}>
              <span className="svc" style={{ fontSize: 13 }}>{bucket.charAt(0) + bucket.slice(1).toLowerCase()}</span>
              <span className="mono" style={{ marginLeft: "auto", color: INK }}>{count.toLocaleString()}</span>
            </div>
          ))}
          <div style={{ padding: "14px 20px", borderTop: `1px solid ${LINE}` }}>
            <p className="mono" style={{ fontSize: 11, color: FAINT, lineHeight: 1.7, margin: 0 }}>
              {cspmRawDiffers
                ? `AWS Security Hub reported ${cspmRawTotal!.toLocaleString()} findings; ${cspmInRegister!.toLocaleString()} records entered the register after aggregation${cspmCounted ? `, and those are already counted in the ${kpi.total_vulnerabilities.toLocaleString()} above` : ""}. The severity split ${cspmSeveritySum === cspmRawTotal ? "is of the reported findings, not of the register records, and " : ""}is never added to the register total.`
                : cspmCounted
                  ? `These records are already counted in the ${kpi.total_vulnerabilities.toLocaleString()} above. This is a severity view of part of the register, not an additional population — the two are never added together.`
                  : "Cloud-misconfiguration findings reported by continuous control testing. Counts here are not added to the register total."}
              {" "}Detection under FRR-VDR is not limited to CVE-type vulnerabilities: cloud
              misconfigurations identified by automated control testing are tracked as
              vulnerabilities in their own right (VDR-CSO-DET).
            </p>
          </div>
        </div>
      </>
      )}

      {/* ──────────────────────────────────────────────
          RISK GAUGES — LEV / IRV / KEV circular meters
         ────────────────────────────────────────────── */}
      <h3 className="sec">Risk classification rates</h3>
      <div className="panel">
        <div style={{ display: "flex", justifyContent: "center", gap: 48, flexWrap: "wrap", padding: "24px 20px 8px" }}>
          <RiskGauge label="LEV Rate" value={kpi.lev_count} max={kpi.total_vulnerabilities} />
          <RiskGauge label="IRV Rate" value={kpi.irv_count} max={kpi.total_vulnerabilities} />
          <RiskGauge label="KEV Rate" value={kpi.kev_count} max={kpi.total_vulnerabilities} />
        </div>
        {/* Written from the published counts. LEV and IRV are three-value string
            classifications upstream, not booleans, so they are read here only as
            the integers the pipeline publishes. */}
        <div className="mono" style={{ textAlign: "center", padding: "4px 20px 20px", fontSize: 11, color: ASH, lineHeight: 1.7 }}>
          {kpi.lev_count === 0 && kpi.irv_count === 0 && kpi.kev_count === 0
            ? "All rates at 0% — no likely-exploitable, internet-reachable, or known-exploited vulnerabilities"
            : <>
                Of {kpi.total_vulnerabilities.toLocaleString()} findings:{" "}
                <span style={{ color: kpi.lev_count > 0 ? AMBER : SIGNAL }}>{kpi.lev_count} likely exploitable (LEV)</span> ·{" "}
                <span style={{ color: kpi.irv_count > 0 ? AMBER : SIGNAL }}>{kpi.irv_count} internet reachable (IRV)</span> ·{" "}
                <span style={{ color: kpi.kev_count > 0 ? RED : SIGNAL }}>{kpi.kev_count} matching the CISA KEV catalog</span>
              </>}
        </div>
      </div>

      {/* ──────────────────────────────────────────────
          ENVIRONMENT OVERVIEW — resource breakdown + posture
         ────────────────────────────────────────────── */}
      {env && (
      <>
        <h3 className="sec">Environment overview</h3>
        <div className="g2">
          {/* Resource Breakdown */}
          <div className="panel">
            <div className="ph"><h4>Resource breakdown</h4><span className="map">{env.total_resources} resources</span></div>
            {Object.entries(env.resource_breakdown).map(([name, count]: [string, any]) => (
              <div className="row" key={name}>
                <span className="svc" style={{ fontSize: 13 }}>{name}</span>
                <span className="mono" style={{ marginLeft: "auto", color: INK }}>{count}</span>
              </div>
            ))}
            <div className="row">
              <span className="svc" style={{ fontSize: 13 }}>Aggregation ratio</span>
              <span className="mono" style={{ marginLeft: "auto", color: INK }}>{env.aggregation_ratio}</span>
            </div>
          </div>
          {/* Posture Score */}
          <div className="panel">
            <div className="ph"><h4>Posture score</h4><span className="map">composite</span></div>
            <div style={{ padding: "24px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <span className="mono" style={{ fontSize: 40, fontWeight: 500, color: INDIGO, lineHeight: 1 }}>{env.posture_score}</span>
                <span className="mono" style={{ color: ASH }}>/10</span>
              </div>
              <div style={{ width: "100%", background: "#0A0E13", borderRadius: 5, height: 8, overflow: "hidden" }}>
                <div style={{ height: "100%", borderRadius: 5, background: INDIGO, transition: "width .5s", width: `${(env.posture_score / 10) * 100}%` }} />
              </div>
            </div>
          </div>
        </div>
      </>
      )}

      {/* ──────────────────────────────────────────────
          DELTA COMPARISON CARDS — 7d and 30d changes
         ────────────────────────────────────────────── */}
      {hasDeltas && (
      <>
        <h3 className="sec">Change comparison</h3>
        <div className="g2">
          {[
            { period: "7-Day Change", delta: d7 },
            { period: "30-Day Change", delta: d30 },
          ].map((p, pi) => (
            <div className="panel" key={pi}>
              <div className="ph"><h4>{p.period}</h4><span className="map">delta</span></div>
              {[
                { label: "Total", value: p.delta.total },
                { label: "Critical", value: p.delta.critical },
                { label: "LEV", value: p.delta.lev },
                { label: "IRV", value: p.delta.irv },
                { label: "Compliance", value: p.delta.compliance, suffix: "%" },
                { label: "CVEs", value: p.delta.unique_cves },
              ].map((item, i) => (
                <div className="row" key={i}>
                  <span className="svc" style={{ fontSize: 13 }}>{item.label}</span>
                  <span style={{ marginLeft: "auto" }}><DeltaArrow value={item.value} suffix={item.suffix || ""} /></span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </>
      )}

      {/* ──────────────────────────────────────────────
          COMPLIANCE BANNER
         ────────────────────────────────────────────── */}
      <h3 className="sec">Compliance status · <span className={`tag ${complianceTag}`} style={{ marginLeft: 6 }}>{complianceLabel}</span></h3>
      <div className="panel">
        <div style={{ padding: "18px 20px" }}>
          {meta.sla_threshold && (
            <div className="mono" style={{ color: ASH, marginBottom: 12, fontSize: 12 }}>
              SLA Threshold: <span style={{ color: INK }}>{meta.sla_threshold}</span>
            </div>
          )}
          {/* Compliance rate bar, measured against the published target rather
              than an assumed 100%. */}
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ flex: 1, background: "#0A0E13", borderRadius: 6, height: 12, overflow: "hidden" }}>
              <div style={{ height: "100%", borderRadius: 6, transition: "width .7s", width: `${Math.min(kpi.compliance_rate, 100)}%`, background: complianceMet ? SIGNAL : kpi.compliance_rate >= 90 ? AMBER : RED }} />
            </div>
            <span className="mono" style={{ fontSize: 16, fontWeight: 600, color: complianceMet ? SIGNAL : AMBER }}>
              {kpi.compliance_rate}%
            </span>
          </div>
          <div className="mono" style={{ fontSize: 11, color: FAINT, lineHeight: 1.7, marginTop: 10 }}>
            {complianceCounts && <>{complianceCounts}. </>}
            {complianceTarget != null
              ? <>Target {complianceTarget}% (VDR Mode 2 output rate).</>
              : <>Rate of findings remediated within their SLA window.</>}
            {complianceStatusPublished && <> Published FRR-CVM-04 status: {complianceStatusPublished}.</>}
          </div>
          {/* FRR Requirements */}
          {data.compliance_requirements && (
            <div className="g2" style={{ marginTop: 16, gap: 6 }}>
              {data.compliance_requirements.map((req: any, i: number) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
                  <Check ok={req.status === "met"} />
                  <span className="mono" style={{ color: ASH, fontSize: 11 }}>{req.id}</span>
                  <span style={{ fontSize: 12, color: ASH, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{req.description}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ──────────────────────────────────────────────
          METHODOLOGY — mirrors the published VDR report
         ────────────────────────────────────────────── */}
      <h3 className="sec">Detection methodology</h3>
      <div className="panel">
        <div className="ph">
          <h4>How findings are detected and rated</h4>
          <span className="map">VER-RPT-HLO · VDR-CSO-DET</span>
        </div>
        <div style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
          {/* Rendered from the published report so site copy cannot drift away
              from the bundle it describes. */}
          {methodology?.detection_approach && (
            <p style={{ fontSize: 13, color: ASH, lineHeight: 1.7, margin: 0 }}>{methodology.detection_approach}</p>
          )}
          {methodology?.prioritization_framework && (
            <p style={{ fontSize: 13, color: ASH, lineHeight: 1.7, margin: 0 }}>{methodology.prioritization_framework}</p>
          )}
          {!methodology && (
            <p style={{ fontSize: 13, color: ASH, lineHeight: 1.7, margin: 0 }}>
              Detection combines authenticated and unauthenticated scanning, software-composition
              and static analysis, threat intelligence (CISA KEV / EPSS), continuous cloud control
              testing, and independent third-party penetration testing. Findings from every source
              enter one register and are rated on potential agency impact.
            </p>
          )}
          <p className="mono" style={{ fontSize: 11, color: FAINT, lineHeight: 1.7, margin: 0 }}>
            Detection is not limited to CVE-type vulnerabilities. Cloud misconfigurations
            identified by automated control testing are tracked as vulnerabilities under
            FRR-VDR (VDR-CSO-DET), which is why CSPM findings appear in this register;
            failures of the detection process itself are tracked the same way (VDR-CSO-FAV).
            {verdictStyle(attestation?.verdict).tag === "ok" && (
              <> Independent penetration-test findings are ingested into the same register
              rather than reported separately (VER-RPT-HLO).</>
            )}
          </p>
        </div>
      </div>

      {/* ──────────────────────────────────────────────
          SCAN SOURCES TABLE — expandable for 3PAO reviewers
         ────────────────────────────────────────────── */}
      {hasScanSources && (
      <div className="panel" style={{ marginTop: 12 }}>
        <div className="ph" style={{ cursor: "pointer" }} onClick={() => setScanTableOpen(!scanTableOpen)}>
          <h4 style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            Scan sources detail
            <span className="mono" style={{ color: ASH, fontSize: 11, fontWeight: 400 }}>{scanSources.length} detection sources on the published report — click to {scanTableOpen ? "collapse" : "expand"}</span>
          </h4>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ color: ASH, transition: "transform .15s", transform: scanTableOpen ? "rotate(180deg)" : "none" }}>
            <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {scanTableOpen && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${LINE}` }}>
                  {["Source", "Type", "Findings", "Last Scan"].map((h, i) => (
                    <th key={i} className="mono" style={{ textAlign: i === 2 ? "right" : "left", padding: "12px 20px", fontSize: 10, letterSpacing: ".05em", color: ASH, textTransform: "uppercase", fontWeight: 500 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {scanSources.map((src: any, i: number) => {
                  // The schema's enum term "incident" (GuardDuty) is clearer
                  // to a reviewer as "threat detection".
                  const type = src.scan_type === "incident"
                    ? "threat detection"
                    : String(src.scan_type || "").replace(/_/g, " ");
                  const last = src.last_scan ? formatDay(src.last_scan) : "—";
                  return (
                    <tr key={i} style={{ borderBottom: `1px solid ${LINE}` }}>
                      <td style={{ padding: "12px 20px", color: INK, fontWeight: 500 }}>{src.source_name}</td>
                      <td style={{ padding: "12px 20px" }}>
                        <span className="mono" style={{ padding: "2px 8px", borderRadius: 6, fontSize: 10, background: `${SOURCE_COLORS[src.category] || FAINT}20`, color: SOURCE_COLORS[src.category] || ASH }}>
                          {src.category || type || "—"}
                        </span>
                      </td>
                      <td className="mono" style={{ padding: "12px 20px", textAlign: "right", color: src.findings == null ? FAINT : INK }}>
                        {src.findings ?? "—"}
                      </td>
                      <td style={{ padding: "12px 20px", color: ASH }}>{last}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}

      {/* ──────────────────────────────────────────────
          ATTACK SURFACE CARD — collapsed by default
         ────────────────────────────────────────────── */}
      {atk && (
        <div className="panel" style={{ marginTop: 12 }}>
          <div className="ph" style={{ cursor: "pointer" }} onClick={() => setAttackSurfaceOpen(!attackSurfaceOpen)}>
            <h4 style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              Attack surface analysis
              <span className="mono" style={{ color: ASH, fontSize: 11, fontWeight: 400 }}>
                {atk.total_attack_paths} attack paths · {atk.critical_attack_paths} critical · blast radius {atk.blast_radius_score.toFixed(1)}
              </span>
            </h4>
            <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {atk.critical_attack_paths === 0 && (
                <span className="tag ok">NO CRITICAL PATHS</span>
              )}
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ color: ASH, transition: "transform .15s", transform: attackSurfaceOpen ? "rotate(180deg)" : "none" }}>
                <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </div>
          {attackSurfaceOpen && (
            <div style={{ padding: "18px 20px" }}>
              <div className="g3">
                {[
                  { l: "Attack Paths", v: atk.total_attack_paths, a: "i" },
                  { l: "Critical Paths", v: atk.critical_attack_paths, a: atk.critical_attack_paths > 0 ? "a" : "s" },
                  { l: "Exploitable", v: atk.exploitable_paths, a: atk.exploitable_paths > 0 ? "a" : "s" },
                  { l: "Blast Radius", v: atk.blast_radius_score.toFixed(1), a: atk.blast_radius_score > 0 ? "a" : "s" },
                  { l: "Graph Nodes", v: atk.graph_node_count, a: "" },
                  { l: "Graph Edges", v: (atk.graph_edge_count ?? 0).toLocaleString(), a: "" },
                ].map((item, i) => (
                  <div className="kpi" key={i}>
                    <div className={`v ${item.a}`}>{item.v}</div>
                    <div className="l">{item.l}</div>
                  </div>
                ))}
              </div>
              {atk.avg_path_risk_score != null && (
                <div className="row" style={{ borderTop: `1px solid ${LINE}`, marginTop: 16 }}>
                  <span className="svc" style={{ fontSize: 13 }}>Average path risk score</span>
                  <span className="mono" style={{ marginLeft: "auto", color: INK }}>{atk.avg_path_risk_score}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ──────────────────────────────────────────────
          CTA
         ────────────────────────────────────────────── */}
      <div className="cta">
        <h3>Found a vulnerability? Report it through coordinated disclosure.</h3>
        <button className="btn" onClick={() => window.location.href = `mailto:${TENANT.SECURITY_EMAIL}?subject=Vulnerability%20Disclosure`}>Submit a report →</button>
      </div>

      {/* Footer */}
      <div className="mono" style={{ paddingTop: 20, marginTop: 24, borderTop: `1px solid ${LINE}`, display: "flex", justifyContent: "flex-end", fontSize: 11, color: FAINT }}>
        <span>Generated {meta.generated_at ? new Date(meta.generated_at).toLocaleDateString() : "N/A"}</span>
      </div>
    </div>
  );
}
