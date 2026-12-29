import { describe, expect, it } from "vitest";
import { parsePublicEnv } from "./env";

describe("parsePublicEnv", () => {
  it("accepts unset and valid values", () => {
    expect(parsePublicEnv({})).toEqual({});
    expect(
      parsePublicEnv({
        NEXT_PUBLIC_API_URL: "https://api.example.com",
        NEXT_PUBLIC_SUPABASE_URL: "https://xyz.supabase.co",
        NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: "0.25",
        NEXT_PUBLIC_SENTRY_ERRORS_SAMPLE_RATE: "1",
        NEXT_PUBLIC_API_CACHE_TTL_MS: "5000",
        NEXT_PUBLIC_API_CACHE_ENABLED: "true",
      }),
    ).toMatchObject({
      NEXT_PUBLIC_API_CACHE_TTL_MS: "5000",
      NEXT_PUBLIC_API_CACHE_ENABLED: "true",
    });
  });

  it("rejects malformed URLs/flags/numbers", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_API_URL: "bad" })).toThrow(
      /Invalid public environment configuration/,
    );
    expect(() =>
      parsePublicEnv({ NEXT_PUBLIC_API_CACHE_ENABLED: "maybe" }),
    ).toThrow(/Invalid public environment configuration/);
    expect(() =>
      parsePublicEnv({ NEXT_PUBLIC_API_CACHE_TTL_MS: "abc" }),
    ).toThrow(/Invalid public environment configuration/);
  });
});
