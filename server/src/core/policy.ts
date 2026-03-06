export interface PolicyDecision {
  allowed: boolean;
  reason?: string;
}

// Local dev policy: allow all, but keep the layer for future enforcement.
export function authorize(_toolFullName: string, _perm: string): PolicyDecision {
  return { allowed: true };
}

