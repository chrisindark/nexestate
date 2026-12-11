/**
 * Content Security Policy for the JSON API.
 *
 * The API normally returns JSON, so the strict policy has no fetchable content
 * to allow. Swagger UI is opt-in (`SWAGGER_ENABLED`) and ships its own inline
 * bootstrap script and stylesheet, so it needs a slightly relaxed policy; the
 * strict policy would render `/docs` blank.
 */
export type ContentSecurityPolicyDirectives = Record<string, string[]>;

export function buildApiContentSecurityPolicy(
  swaggerEnabled: boolean,
): ContentSecurityPolicyDirectives {
  if (!swaggerEnabled) {
    return {
      defaultSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
    };
  }

  return {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    objectSrc: ["'none'"],
    scriptSrc: ["'self'", "'unsafe-inline'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:'],
    fontSrc: ["'self'", 'data:'],
    connectSrc: ["'self'"],
  };
}
