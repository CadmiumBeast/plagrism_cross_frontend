"use client";

import React, {
  useState,
  useCallback,
  useRef,
  useMemo,
  useEffect,
} from "react";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface StudentSummary {
  files: string[];
  max_score: number;
  avg_score: number;
  flagged: boolean;
}

interface AnalyzeResponse {
  status: string;
  students: Record<string, StudentSummary>;
}

interface LineMatch {
  a_start: number;
  a_end: number;
  b_start: number;
  b_end: number;
  other_student: string;
  other_file: string;
  combined_score: number;
  model_confidence: number;
  structural_similarity: number;
  severity: "high" | "medium" | "low";
}

interface FileMatchesResponse {
  file: string;
  student: string;
  code: string;
  matches: LineMatch[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const API = "https://pl-30cf0452914847ef8924240f5ed98f14.ecs.ap-southeast-1.on.aws/";
// const API = process.env.NEXT_PUBLIC_API_URL;

// One stable colour per student — assigned on first sight, consistent forever.
const STUDENT_PALETTE = [
  "#5DCAA5", // teal
  "#85B7EB", // blue
  "#AFA9EC", // purple
  "#F0997B", // coral
  "#FAC775", // amber
  "#97C459", // green
  "#ED93B1", // pink
];

type Severity = "high" | "medium" | "low";

// Severity → Tailwind utility classes (kept consistent with the rest of the app's red/amber/neutral scale)
const SEV_DOT: Record<Severity, string> = {
  high:   "bg-red-400",
  medium: "bg-amber-400",
  low:    "bg-neutral-400",
};

const SEV_HIGHLIGHT: Record<Severity, string> = {
  high:   "bg-red-500/15 hover:bg-red-500/25",
  medium: "bg-amber-500/15 hover:bg-amber-500/25",
  low:    "bg-neutral-500/10 hover:bg-neutral-500/20",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function shortName(path: string) {
  return path.split("/").pop() ?? path;
}

function getSeverity(score: number): Severity {
  return score >= 75 ? "high" : score >= 50 ? "medium" : "low";
}

function severityBadgeClass(sev: Severity) {
  return {
    high:   "bg-red-900/50 text-red-300 border border-red-700/60",
    medium: "bg-amber-900/50 text-amber-300 border border-amber-700/60",
    low:    "bg-neutral-800/80 text-neutral-400 border border-neutral-700",
  }[sev];
}

// ---------------------------------------------------------------------------
// Spinner
// ---------------------------------------------------------------------------
function Spinner({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Tooltip shown on a highlighted line
// ---------------------------------------------------------------------------
function MatchTooltip({
  matches,
  studentColors,
  onJumpTo,
}: {
  matches: LineMatch[];
  studentColors: Record<string, string>;
  onJumpTo: (student: string, file: string) => void;
}) {
  return (
    <div className="bg-neutral-900 border border-white/10 rounded-lg shadow-2xl px-2.5 py-2 min-w-[210px] max-w-[300px] text-[11px] text-neutral-300 leading-relaxed">
      <p className="font-semibold text-[11px] text-neutral-200 mb-1.5">Matched with</p>
      {matches.map((m, i) => (
        <button
          key={i}
          onClick={(e) => {
            e.stopPropagation();
            onJumpTo(m.other_student, m.other_file);
          }}
          className={`group/match w-full flex items-center gap-1.5 pt-1.5 mt-1.5 text-left rounded px-1 -mx-1 hover:bg-white/5 transition-colors cursor-pointer ${i === 0 ? "border-t border-white/10" : "border-t border-white/5"}`}
        >
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ background: studentColors[m.other_student] ?? "#888" }}
          />
          <span className="flex-1 truncate">
            <span className="text-neutral-200 font-medium">{m.other_student}</span>
            <span className="text-neutral-500"> · {shortName(m.other_file)}</span>
          </span>
          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${severityBadgeClass(m.severity)}`}>
            {m.combined_score}%
          </span>
          <span className="text-neutral-600 opacity-0 group-hover/match:opacity-100 transition-opacity shrink-0">→</span>
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// A single line in the code viewer
// ---------------------------------------------------------------------------
function CodeLine({
  lineNumber,
  text,
  lineMatches,
  studentColors,
  onJumpTo,
}: {
  lineNumber: number;
  text: string;
  lineMatches: LineMatch[];
  studentColors: Record<string, string>;
  onJumpTo: (student: string, file: string) => void;
}) {
  if (lineMatches.length === 0) {
    return (
      <div className="flex">
        <span className="min-w-[44px] shrink-0 text-right pr-4 text-neutral-600 select-none text-[11px]">
          {lineNumber}
        </span>
        <span className="flex-1 whitespace-pre">{text}</span>
      </div>
    );
  }

  const topSev: Severity = lineMatches.some((m) => m.severity === "high")
    ? "high"
    : lineMatches.some((m) => m.severity === "medium")
    ? "medium"
    : "low";

  // One coloured stripe segment per distinct matched student.
  const uniqueStudents = [...new Set(lineMatches.map((m) => m.other_student))];

  return (
    <div className="relative flex group cursor-pointer">
      <span className="min-w-[44px] shrink-0 text-right pr-4 text-neutral-600 select-none text-[11px]">
        {lineNumber}
      </span>

      <span className="flex flex-col gap-px w-1 shrink-0 mr-1.5 self-stretch">
        {uniqueStudents.map((s) => (
          <span
            key={s}
            className="flex-1 min-h-[4px] rounded-[1px]"
            style={{ background: studentColors[s] }}
          />
        ))}
      </span>

      <span className={`flex-1 whitespace-pre rounded px-1 transition-colors ${SEV_HIGHLIGHT[topSev]}`}>
        {text}
      </span>

      <div className="hidden group-hover:block absolute left-0 top-full z-50">
        <MatchTooltip matches={lineMatches} studentColors={studentColors} onJumpTo={onJumpTo} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Code viewer panel
// ---------------------------------------------------------------------------
function CodeViewer({
  fileData,
  loading,
  studentColors,
  onJumpTo,
}: {
  fileData: FileMatchesResponse | null;
  loading: boolean;
  studentColors: Record<string, string>;
  onJumpTo: (student: string, file: string) => void;
}) {
  // Hooks must run unconditionally — compute before any early return.
  const lines = useMemo(() => (fileData ? fileData.code.split("\n") : []), [fileData]);

  const lineMatchMap = useMemo(() => {
    const map: Record<number, LineMatch[]> = {};
    if (!fileData) return map;
    for (const m of fileData.matches) {
      for (let i = m.a_start; i <= m.a_end; i++) {
        if (!map[i]) map[i] = [];
        map[i].push(m);
      }
    }
    return map;
  }, [fileData]);

  const firstFlaggedIndex = useMemo(() => {
    const keys = Object.keys(lineMatchMap).map(Number);
    return keys.length ? Math.min(...keys) : -1;
  }, [lineMatchMap]);

  const firstFlaggedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    firstFlaggedRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [fileData]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center gap-3 text-neutral-500">
        <Spinner className="h-4 w-4" />
        <span className="text-sm">Loading file…</span>
      </div>
    );
  }

  if (!fileData) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-neutral-600">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="12" y1="12" x2="12" y2="16" />
          <line x1="12" y1="10" x2="12.01" y2="10" />
        </svg>
        <p className="text-sm">Select a file from the sidebar</p>
      </div>
    );
  }

  const flaggedLines = Object.keys(lineMatchMap).length;
  const highCount = fileData.matches.filter((m) => m.severity === "high").length;

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Stats bar */}
      <div className="flex items-center gap-4 px-5 py-2 border-b border-neutral-800/50 shrink-0 bg-white/[0.01] text-[11px]">
        <span className="text-neutral-500">{lines.length} lines</span>
        <span className="text-neutral-700">·</span>
        <span className="text-neutral-500">
          <span className={flaggedLines > 0 ? "text-amber-400 font-medium" : ""}>{flaggedLines}</span> flagged lines
        </span>
        {highCount > 0 && (
          <>
            <span className="text-neutral-700">·</span>
            <span className="text-red-400 font-medium">{highCount} high-risk regions</span>
          </>
        )}

        {/* Legend */}
        <div className="ml-auto flex items-center gap-3">
          {(["high", "medium", "low"] as const).map((s) => (
            <span key={s} className="flex items-center gap-1.5 text-neutral-500">
              <span className={`w-2.5 h-2.5 rounded-sm inline-block opacity-70 ${SEV_DOT[s]}`} />
              {s}
            </span>
          ))}
          <span className="text-neutral-700 ml-1">hover to inspect</span>
        </div>
      </div>

      {/* Code scroll area */}
      <div className="flex-1 overflow-auto p-4">
        <div className="font-mono text-[12.5px] leading-[1.75] text-neutral-300">
          {lines.map((text, i) => (
            <div key={i} ref={i === firstFlaggedIndex ? firstFlaggedRef : undefined}>
              <CodeLine
                lineNumber={i + 1}
                text={text}
                lineMatches={lineMatchMap[i] ?? []}
                studentColors={studentColors}
                onJumpTo={onJumpTo}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------
function Sidebar({
  students,
  studentColors,
  activeStudent,
  activeFile,
  onSelectFile,
}: {
  students: Record<string, StudentSummary>;
  studentColors: Record<string, string>;
  activeStudent: string | null;
  activeFile: string | null;
  onSelectFile: (student: string, file: string) => void;
}) {
  const [openStudents, setOpenStudents] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");

  const toggleStudent = (name: string) => {
    setOpenStudents((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  const filtered = Object.entries(students)
    .filter(([name]) => name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort(([, a], [, b]) => b.max_score - a.max_score);

  return (
    <div className="flex flex-col border-r border-neutral-800 shrink-0 overflow-hidden w-[230px] bg-white/[0.015]">
      <div className="px-4 py-3 border-b border-neutral-800 shrink-0 space-y-2">
        <p className="text-[10px] font-semibold text-neutral-500 uppercase tracking-widest">
          Students &amp; files
        </p>
        <div className="relative">
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="absolute left-2 top-1/2 -translate-y-1/2 text-neutral-600 pointer-events-none"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search students…"
            className="w-full bg-neutral-900 border border-neutral-800 focus:border-indigo-600 rounded-lg pl-7 pr-2 py-1.5 text-xs text-neutral-200 placeholder-neutral-600 outline-none transition-colors"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-2">
        {filtered.length === 0 && (
          <p className="text-xs text-neutral-600 text-center px-3 py-4">No students match &ldquo;{query}&rdquo;</p>
        )}
        {filtered.map(([name, summary]) => {
            const isOpen = openStudents.has(name) || name === activeStudent;
            const color = studentColors[name];
            const sev = getSeverity(summary.max_score);

            return (
              <div key={name} className="mb-0.5">
                {/* Student row */}
                <button
                  onClick={() => toggleStudent(name)}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-neutral-800/60 transition-colors text-left"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: color }}
                  />
                  <span className="text-sm font-medium text-neutral-200 flex-1 truncate">{name}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold shrink-0 ${severityBadgeClass(sev)}`}>
                    {Math.round(summary.max_score)}%
                  </span>
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                    className={`shrink-0 text-neutral-600 transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`}
                  >
                    <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>

                {/* File list */}
                {isOpen && (
                  <div className="pl-4 pr-2 pb-1">
                    {summary.files.map((filePath) => {
                      const isActive = activeStudent === name && activeFile === filePath;
                      return (
                        <button
                          key={filePath}
                          onClick={() => onSelectFile(name, filePath)}
                          className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left transition-colors
                            ${isActive
                              ? "bg-neutral-800 text-neutral-100"
                              : "text-neutral-400 hover:bg-neutral-800/50 hover:text-neutral-200"
                            }`}
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            className="shrink-0 text-neutral-600"
                          >
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                          </svg>
                          <span className="text-xs truncate flex-1">{shortName(filePath)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// File header bar (above code viewer)
// ---------------------------------------------------------------------------
function FileHeader({
  student,
  filePath,
  studentColors,
}: {
  student: string | null;
  filePath: string | null;
  studentColors: Record<string, string>;
}) {
  if (!student || !filePath) {
    return (
      <div className="flex items-center gap-3 px-5 py-3 border-b border-neutral-800 shrink-0">
        <span className="text-sm text-neutral-600">No file selected</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 px-5 py-3 border-b border-neutral-800 shrink-0">
      <span
        className="w-2.5 h-2.5 rounded-full shrink-0"
        style={{ background: studentColors[student] }}
      />
      <span className="text-sm font-semibold text-neutral-200">{student}</span>
      <span className="text-neutral-700">/</span>
      <span className="text-sm font-mono text-neutral-300">{shortName(filePath)}</span>
      <span className="text-[10px] text-neutral-600 font-mono truncate hidden sm:block ml-1">
        {filePath}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Upload section (shown before results are loaded)
// ---------------------------------------------------------------------------
function UploadSection({ onResult }: { onResult: (data: AnalyzeResponse) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleUpload = async () => {
    if (!file) return;
    setLoading(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await fetch(`${API}/analyze`, { method: "POST", body: form });
      if (!res.ok) throw new Error(`Server error: ${res.status}`);
      const data: AnalyzeResponse = await res.json();
      onResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped?.name.endsWith(".zip")) setFile(dropped);
  };

  return (
    <div className="max-w-xl mx-auto px-4 py-24 space-y-6">
      <header className="text-center space-y-3">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-700 shadow-xl shadow-indigo-950/60 mb-1">
          <span className="text-2xl">🔍</span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-400 via-violet-400 to-cyan-400 bg-clip-text text-transparent">
          Plagiarism Detector
        </h1>
        <p className="text-neutral-500 text-sm leading-relaxed">
          Each top-level folder in the ZIP is treated as one student submission.
        </p>
      </header>

      <div className="bg-neutral-900/60 border border-neutral-800 rounded-2xl p-5 shadow-xl">
        <div
          onClick={() => inputRef.current?.click()}
          onDrop={onDrop}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          className={`cursor-pointer rounded-xl border-2 border-dashed transition-all duration-200 p-8 text-center mb-4
            ${dragging
              ? "border-indigo-500 bg-indigo-950/30 scale-[1.01]"
              : file
                ? "border-indigo-700/60 bg-indigo-950/10"
                : "border-neutral-700 hover:border-neutral-500 hover:bg-neutral-800/30"
            }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".zip"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          {file ? (
            <>
              <div className="text-3xl mb-2">📦</div>
              <p className="text-sm font-semibold text-indigo-300">{file.name}</p>
              <p className="text-[11px] text-neutral-500 mt-1">
                {(file.size / 1024).toFixed(1)} KB · Click to change
              </p>
            </>
          ) : (
            <>
              <div className="text-3xl mb-2 opacity-40">📂</div>
              <p className="text-sm font-medium text-neutral-400">
                {dragging ? "Drop your ZIP here" : "Drop a ZIP archive or click to browse"}
              </p>
              <p className="text-[11px] text-neutral-600 mt-1">.zip only · one folder per student</p>
            </>
          )}
        </div>

        <button
          onClick={handleUpload}
          disabled={loading || !file}
          className="w-full flex items-center justify-center gap-2.5 font-semibold py-2.5 px-6 rounded-xl
            bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500
            disabled:from-neutral-800 disabled:to-neutral-800 disabled:text-neutral-600
            text-white transition-all duration-200 shadow-lg shadow-indigo-950/50 text-sm
            disabled:shadow-none disabled:cursor-not-allowed"
        >
          {loading ? <><Spinner className="h-4 w-4" /> Scanning…</> : <><span>⚡</span> Scan Archive</>}
        </button>

        {loading && (
          <div className="mt-3 h-1 w-full rounded-full bg-neutral-800 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-indigo-600 to-violet-500 rounded-full animate-pulse w-2/3" />
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-red-800/60 bg-red-950/20 px-4 py-3 flex items-start gap-3">
            <span className="text-red-400 shrink-0">⚠</span>
            <p className="text-sm text-red-300">{error}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------
export default function PlagiarismDashboard() {
  const [students, setStudents] = useState<Record<string, StudentSummary> | null>(null);
  const [studentColors, setStudentColors] = useState<Record<string, string>>({});
  const [activeStudent, setActiveStudent] = useState<string | null>(null);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [fileData, setFileData] = useState<FileMatchesResponse | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const handleSelectFile = useCallback(async (student: string, file: string) => {
    setActiveStudent(student);
    setActiveFile(file);
    setFileData(null);
    setFileError(null);
    setFileLoading(true);
    try {
      const res = await fetch(
        `${API}/file-matches?student=${encodeURIComponent(student)}&file=${encodeURIComponent(file)}`
      );
      if (!res.ok) throw new Error(`Server error: ${res.status}`);
      const data: FileMatchesResponse = await res.json();
      setFileData(data);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setFileLoading(false);
    }
  }, []);

  const handleResult = useCallback((data: AnalyzeResponse) => {
    const names = Object.keys(data.students);
    const colors: Record<string, string> = {};
    names.forEach((n, i) => {
      colors[n] = STUDENT_PALETTE[i % STUDENT_PALETTE.length];
    });
    setStudents(data.students);
    setStudentColors(colors);

    // Jump straight into the most suspicious submission instead of an empty state.
    const top = names
      .filter((n) => data.students[n].files.length > 0)
      .sort((a, b) => data.students[b].max_score - data.students[a].max_score)[0];

    if (top) {
      handleSelectFile(top, data.students[top].files[0]);
    } else {
      setActiveStudent(null);
      setActiveFile(null);
      setFileData(null);
    }
  }, [handleSelectFile]);

  // ── Before scan ──────────────────────────────────────────────────────────
  if (!students) {
    return (
      <main className="min-h-screen bg-neutral-950 text-neutral-100">
        <div className="h-1 w-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500" />
        <UploadSection onResult={handleResult} />
      </main>
    );
  }

  // ── After scan: sidebar + viewer ─────────────────────────────────────────
  return (
    <main className="h-screen flex flex-col bg-neutral-950 text-neutral-100 overflow-hidden">
      {/* Top accent bar */}
      <div className="h-1 w-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500 shrink-0" />

      {/* App chrome header */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-neutral-800 shrink-0">
        <div className="flex items-center gap-3">
          <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-600 to-violet-700 flex items-center justify-center text-sm shrink-0">
            🔍
          </span>
          <span className="text-sm font-semibold text-neutral-200">Plagiarism Detector</span>
          <span className="text-neutral-700">·</span>
          <span className="text-xs text-neutral-500">
            {Object.keys(students).length} students · click a file to inspect
          </span>
        </div>
        <button
          onClick={() => {
            setStudents(null);
            setFileData(null);
            setActiveStudent(null);
            setActiveFile(null);
          }}
          className="text-xs text-neutral-500 hover:text-neutral-200 border border-neutral-800 hover:border-neutral-600
            rounded-lg px-3 py-1.5 transition-colors"
        >
          New scan
        </button>
      </div>

      {/* Body: sidebar + right panel */}
      <div className="flex flex-1 overflow-hidden">
        <Sidebar
          students={students}
          studentColors={studentColors}
          activeStudent={activeStudent}
          activeFile={activeFile}
          onSelectFile={handleSelectFile}
        />

        {/* Right panel */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <FileHeader student={activeStudent} filePath={activeFile} studentColors={studentColors} />

          {fileError && (
            <div className="mx-5 mt-4 rounded-xl border border-red-800/60 bg-red-950/20 px-4 py-3 flex items-start gap-3 shrink-0">
              <span className="text-red-400 shrink-0">⚠</span>
              <p className="text-sm text-red-300">{fileError}</p>
            </div>
          )}

          <CodeViewer
            fileData={fileData}
            loading={fileLoading}
            studentColors={studentColors}
            onJumpTo={handleSelectFile}
          />
        </div>
      </div>
    </main>
  );
}
