import { apiRequest, type ApiSchemas } from '@nexestate/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OpenAPI typed apiRequest', () => {
  it('interpolates path params, serializes query params, and sends typed JSON bodies', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      );

    await apiRequest('/api/v1/properties', {
      method: 'GET',
      query: { page: 2, limit: 25, status: 'active', search: '' },
      bypassCache: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [firstUrl, firstInit] = fetchMock.mock.calls[0]!;
    expect(String(firstUrl)).toBe(
      '/api/v1/properties?page=2&limit=25&status=active',
    );
    expect(firstInit?.method).toBe('GET');

    const body: ApiSchemas['CreateBuildingDto'] = {
      name: 'Tower A',
      status: 'active',
    };
    await apiRequest('/api/v1/properties/{propertyId}/buildings', {
      method: 'POST',
      params: { propertyId: 'prop-123' },
      body,
    });

    const [secondUrl, secondInit] = fetchMock.mock.calls[1]!;
    expect(String(secondUrl)).toBe('/api/v1/properties/prop-123/buildings');
    expect(secondInit?.method).toBe('POST');
    expect(secondInit?.body).toBe(JSON.stringify(body));
  });
});
