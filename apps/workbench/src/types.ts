import { PageId } from "./routes";

export interface ProjectInfo {
  id: string;
  projectDir: string;
  config: {
    app: { baseUrl: string; mode: string; allowedOrigins?: string[] };
    instrumentation: { frontend: string; backend: string };
    privacy?: {
      retentionDays: number;
      maxEvidenceMiB: number;
      screenshots: string;
    };
  };
  trust?: {
    approved: boolean;
    fingerprint?: string;
    approvedAt?: string;
    reason?: string;
  };
}

export interface FeatureItem {
  id: string;
  name: string;
  description: string;
  created_at: string;
  archived_at?: string | null;
}

export interface RunItem {
  id: string;
  project_id: string;
  base_ref: string | null;
  head_fingerprint: string;
  mode: string;
  status: string;
  created_at: string;
  ended_at: string | null;
  integrity_status: string;
}

export interface InspectorDetails {
  title: string;
  kind: string;
  sourceFile?: string;
  sourceLine?: number;
  sourceCol?: number;
  confidence?: string;
  provenance: "OBSERVED" | "STATIC" | "ANNOTATED" | "INFERRED" | "UNKNOWN";
  relatedCalls?: string[];
  details?: string;
}

export interface SurfaceProps {
  project: ProjectInfo | null;
  connected: boolean;
  isProfessional: boolean;
  onNavigate: (page: PageId, gateId?: string) => void;
  onInspect: (details: InspectorDetails) => void;
  onNotify: (kind: "info" | "success" | "error", message: string) => void;
  onRefreshProject: () => void;
}
