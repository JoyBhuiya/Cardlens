import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  takeRateLimit: vi.fn(),
  sendVerificationOTP: vi.fn(),
  signInEmailOTP: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/env", () => ({ LIMITS: { signInCodesPerHour: 5, signInTriesPer15Min: 10 } }));
vi.mock("@/lib/usage", () => ({
  clientIp: async () => "203.0.113.7",
  hashIp: (v: string) => `h(${v})`,
  takeRateLimit: mocks.takeRateLimit,
}));
vi.mock("@/lib/auth", () => ({
  auth: () => ({ api: { sendVerificationOTP: mocks.sendVerificationOTP, signInEmailOTP: mocks.signInEmailOTP } }),
}));

import { sendSignInCode, verifySignInCode } from "@/app/login/actions";

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

describe("sign-in actions are rate limited", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sends a code while under the limit, keyed per IP and per email", async () => {
    mocks.takeRateLimit.mockResolvedValue(true);
    const res = await sendSignInCode({}, form({ email: "A@example.com" }));
    expect(res.sent).toBe(true);
    expect(mocks.sendVerificationOTP).toHaveBeenCalledOnce();
    expect(mocks.takeRateLimit.mock.calls.map((c) => c[0])).toEqual([
      "signin-send:ip:h(203.0.113.7)",
      "signin-send:email:h(a@example.com)",
    ]);
  });

  it("sends no email once the limit is used up", async () => {
    mocks.takeRateLimit.mockResolvedValue(false);
    const res = await sendSignInCode({}, form({ email: "a@example.com" }));
    expect(res.error).toMatch(/wait/i);
    expect(mocks.sendVerificationOTP).not.toHaveBeenCalled();
  });

  it("does not check the code once tries are used up", async () => {
    mocks.takeRateLimit.mockResolvedValueOnce(true).mockResolvedValueOnce(false); // IP ok, email over
    const res = await verifySignInCode({}, form({ email: "a@example.com", code: "123456" }));
    expect(res.error).toMatch(/too many tries/i);
    expect(mocks.signInEmailOTP).not.toHaveBeenCalled();
  });
});
