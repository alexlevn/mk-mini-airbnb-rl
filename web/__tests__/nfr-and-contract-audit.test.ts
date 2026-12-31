import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatIsoDate,
  formatNightlyRate,
  formatUsdCents,
  resolveMediaUrl,
} from "@/lib/format";

const WEB_ROOT = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");
const OPENAPI_PATH = path.join(REPO_ROOT, "contracts", "openapi.yaml");

const SOURCE_DIRECTORIES = ["app", "components", "features", "lib"] as const;

// Match Vietnamese diacritic letters after NFC normalization without flagging typography symbols like × (U+00D7).
const VIETNAMESE_DIACRITICS_RE =
  /[ÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝàáâãèéêìíòóôõùúýĂăĐđĨĩŨũƠơƯư\u1EA0-\u1EF9]/u;

// Allow product name Mini-airbnb / mini-airbnb / mini_airbnb while rejecting standalone Airbnb branding.
const STANDALONE_AIRBNB_RE = /(?<!mini[-_])\bairbnb\b/gi;

const OPENAPI_PATH_DECLARATION_RE = /^  (\/api\/v1\/[^\s:]+|\/health):$/;
// Consume JS comments alongside string/template literals so apostrophes in comments cannot desync quote matching.
const COMMENT_OR_LITERAL_RE =
  /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|`([^`]*?)`|'([^']*?)'|"([^"]*?)"/g;
const HEALTH_ENDPOINT_RE = /^(?:\$\{[^}]+\}|https?:\/\/[^/\s]+)?\/health$/;

const MIN_ERROR_AWARE_SSR_PAGES = 13;
const MIN_OPENAPI_PATHS = 45;
const MIN_DISCOVERED_WEB_ENDPOINTS = 30;

function walkTsFiles(directory: string): string[] {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }

  return results.sort();
}

function collectWebSourceFiles(): string[] {
  return SOURCE_DIRECTORIES.flatMap((dir) =>
    walkTsFiles(path.join(WEB_ROOT, dir)),
  );
}

function toWebRelativePath(absolutePath: string): string {
  return path.relative(WEB_ROOT, absolutePath).split(path.sep).join("/");
}

function normalizeOpenApiPath(rawPath: string): string {
  return rawPath.replace(/\{[^/}]+\}/g, "{param}");
}

function extractNormalizedOpenApiPaths(yamlContent: string): Set<string> {
  const paths = new Set<string>();

  for (const rawLine of yamlContent.split(/\r?\n/)) {
    const match = OPENAPI_PATH_DECLARATION_RE.exec(rawLine);
    if (match?.[1]) {
      paths.add(normalizeOpenApiPath(match[1]));
    }
  }

  return paths;
}

function normalizeClientEndpointLiteral(literal: string): string | null {
  const apiStart = literal.indexOf("/api/v1/");
  let endpoint: string;

  if (apiStart !== -1) {
    endpoint = literal.slice(apiStart);
  } else if (HEALTH_ENDPOINT_RE.test(literal)) {
    endpoint = "/health";
  } else {
    return null;
  }

  const queryStart = endpoint.indexOf("?");
  if (queryStart !== -1) {
    endpoint = endpoint.slice(0, queryStart);
  }

  // Strip trailing query/suffix interpolation attached directly to the final segment (e.g. `/listings${suffix}`).
  endpoint = endpoint.replace(/(?<!\/)\$\{[^}]+\}$/g, "");

  // Normalize path parameter interpolations such as `${encodeURIComponent(id)}` to `{param}`.
  endpoint = endpoint.replace(/\$\{[^}]+\}/g, "{param}");

  return endpoint;
}

function extractClientEndpointsFromSource(source: string): string[] {
  const endpoints: string[] = [];

  for (const match of source.matchAll(COMMENT_OR_LITERAL_RE)) {
    const literal = match[1] ?? match[2] ?? match[3];
    if (!literal) {
      continue;
    }

    const normalized = normalizeClientEndpointLiteral(literal);
    if (normalized) {
      endpoints.push(normalized);
    }
  }

  return endpoints;
}

describe("Web NFR formatting and media URL resolution", () => {
  it("formats USD integer cents and nightly rates and rejects floats or negative values", () => {
    expect(formatUsdCents(0)).toBe("$0");
    expect(formatUsdCents(12000)).toBe("$120");
    expect(formatNightlyRate(12000)).toBe("$120 / night");
    expect(formatUsdCents(125050)).toBe("$1,250.50");

    expect(() => formatUsdCents(-1)).toThrow(RangeError);
    expect(() => formatUsdCents(-100)).toThrow(RangeError);
    expect(() => formatUsdCents(120.5)).toThrow(RangeError);
    expect(() => formatUsdCents(Number.NaN)).toThrow(RangeError);
    expect(() => formatUsdCents(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => formatNightlyRate(-500)).toThrow(RangeError);
    expect(() => formatNightlyRate(99.99)).toThrow(RangeError);
  });

  it("formats ISO dates in UTC and rejects invalid calendar dates", () => {
    expect(formatIsoDate("2027-05-10")).toBe("May 10, 2027");
    expect(() => formatIsoDate("2027-02-29")).toThrow(RangeError);
    expect(() => formatIsoDate("2027-13-01")).toThrow(RangeError);
    expect(() => formatIsoDate("05/10/2027")).toThrow(RangeError);
  });

  it("resolves seed upload relative paths against dev and E2E API base URLs", () => {
    expect(
      resolveMediaUrl(
        "/uploads/avatars/seed-host-elena.png",
        "http://localhost:23313",
      ),
    ).toBe("http://localhost:23313/uploads/avatars/seed-host-elena.png");

    expect(
      resolveMediaUrl(
        "/uploads/avatars/seed-host-elena.png",
        "http://127.0.0.1:23319",
      ),
    ).toBe("http://127.0.0.1:23319/uploads/avatars/seed-host-elena.png");

    expect(
      resolveMediaUrl(
        "/uploads/listings/seed-austin-loft-1.png",
        "http://localhost:23313",
      ),
    ).toBe("http://localhost:23313/uploads/listings/seed-austin-loft-1.png");

    expect(
      resolveMediaUrl(
        "/uploads/listings/seed-austin-loft-1.png",
        "http://127.0.0.1:23319/",
      ),
    ).toBe("http://127.0.0.1:23319/uploads/listings/seed-austin-loft-1.png");

    expect(() =>
      resolveMediaUrl(
        "/uploads/listings/../secret.png",
        "http://localhost:23313",
      ),
    ).toThrow(RangeError);
  });
});

describe("Web static NFR audit", () => {
  const sourceFiles = collectWebSourceFiles();

  it("contains zero Vietnamese diacritic characters across app, components, features, and lib", () => {
    expect(sourceFiles.length).toBeGreaterThan(0);

    // Sanity-check the detector so NFC/NFD Vietnamese text is caught while × is permitted.
    expect(VIETNAMESE_DIACRITICS_RE.test("Tiếng Việt".normalize("NFC"))).toBe(
      true,
    );
    expect(VIETNAMESE_DIACRITICS_RE.test("× Busy".normalize("NFC"))).toBe(
      false,
    );

    const violations: string[] = [];

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, "utf8").normalize("NFC");
      const lines = content.split(/\r?\n/);

      lines.forEach((line, index) => {
        if (VIETNAMESE_DIACRITICS_RE.test(line)) {
          violations.push(
            `${toWebRelativePath(filePath)}:${index + 1}: ${line.trim()}`,
          );
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("contains zero standalone copyrighted Airbnb brand references outside Mini-airbnb", () => {
    expect("Mini-airbnb mini-airbnb mini_airbnb".match(STANDALONE_AIRBNB_RE)).toBeNull();
    expect("Welcome to Airbnb".match(STANDALONE_AIRBNB_RE)).toEqual(["Airbnb"]);

    const violations: string[] = [];

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, "utf8");
      const lines = content.split(/\r?\n/);

      lines.forEach((line, index) => {
        const matches = line.match(STANDALONE_AIRBNB_RE);
        if (matches) {
          violations.push(
            `${toWebRelativePath(filePath)}:${index + 1}: ${matches.join(", ")}`,
          );
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("renders role=\"alert\" and a Retry control in every SSR page handling session.status === \"error\"", () => {
    const pageFiles = walkTsFiles(path.join(WEB_ROOT, "app")).filter((file) =>
      file.endsWith(`${path.sep}page.tsx`),
    );

    const errorAwarePages = pageFiles.filter((file) =>
      fs.readFileSync(file, "utf8").includes('session.status === "error"'),
    );

    expect(errorAwarePages.length).toBeGreaterThanOrEqual(
      MIN_ERROR_AWARE_SSR_PAGES,
    );

    const violations: string[] = [];

    for (const pageFile of errorAwarePages) {
      const content = fs.readFileSync(pageFile, "utf8");
      const relPath = toWebRelativePath(pageFile);

      // Inspect the rendered error section (either `session.status === "error"` or `loadState.status === "error"`).
      const errorRenderIdx = content.lastIndexOf('.status === "error" ? (');
      if (errorRenderIdx === -1) {
        violations.push(`${relPath}: missing SSR error render branch`);
        continue;
      }

      const sectionEndIdx = content.indexOf("</section>", errorRenderIdx);
      const errorSection =
        sectionEndIdx === -1
          ? content.slice(errorRenderIdx)
          : content.slice(errorRenderIdx, sectionEndIdx + "</section>".length);

      if (!errorSection.includes('role="alert"')) {
        violations.push(`${relPath}: SSR error section is missing role="alert"`);
      }

      if (!/>\s*Retry\s*</.test(errorSection)) {
        violations.push(
          `${relPath}: SSR error section is missing a Retry button or link`,
        );
      }
    }

    expect(violations).toEqual([]);
  });
});

describe("Web API client contract audit against contracts/openapi.yaml", () => {
  it("matches every /api/v1/... and /health endpoint called in web/lib/api/*.ts to contracts/openapi.yaml", () => {
    const openApiContent = fs.readFileSync(OPENAPI_PATH, "utf8");
    const openApiPaths = extractNormalizedOpenApiPaths(openApiContent);

    expect(openApiPaths.has("/health")).toBe(true);
    expect(openApiPaths.size).toBeGreaterThanOrEqual(MIN_OPENAPI_PATHS);

    // Ensure module import specifiers like "@/lib/api/health" are never mistaken for HTTP endpoints.
    expect(normalizeClientEndpointLiteral("@/lib/api/health")).toBeNull();
    expect(
      normalizeClientEndpointLiteral("${normalizeApiBaseUrl(baseUrl)}/health"),
    ).toBe("/health");

    const apiFiles = walkTsFiles(path.join(WEB_ROOT, "lib", "api")).filter(
      (file) => file.endsWith(".ts"),
    );
    expect(apiFiles.length).toBeGreaterThan(0);

    const unmatchedEndpoints: string[] = [];
    const emptyApiFiles: string[] = [];
    const discoveredEndpoints = new Set<string>();

    for (const apiFile of apiFiles) {
      const content = fs.readFileSync(apiFile, "utf8");
      const endpoints = extractClientEndpointsFromSource(content);
      const relPath = toWebRelativePath(apiFile);

      if (endpoints.length === 0) {
        emptyApiFiles.push(relPath);
        continue;
      }

      for (const endpoint of endpoints) {
        discoveredEndpoints.add(endpoint);
        if (!openApiPaths.has(endpoint)) {
          unmatchedEndpoints.push(`${relPath}: ${endpoint}`);
        }
      }
    }

    expect(emptyApiFiles).toEqual([]);
    expect(discoveredEndpoints.size).toBeGreaterThanOrEqual(
      MIN_DISCOVERED_WEB_ENDPOINTS,
    );
    expect(unmatchedEndpoints).toEqual([]);
  });
});
