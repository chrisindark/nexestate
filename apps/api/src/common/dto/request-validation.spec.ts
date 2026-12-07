import { Controller, Get, Param, Query, ValidationPipe } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { IsBoolean, IsOptional } from 'class-validator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DashboardOverviewQueryDto } from '../../dashboard/dto/dashboard-query.dto.js';
import { PreviewInvitationQueryDto } from '../../invitations/dto/invitations-query.dto.js';
import { AvailableLodgeRoomsQueryDto } from '../../lodge/dto/lodge-query.dto.js';
import { BusinessAssignmentParamsDto, IdParamDto } from './params.dto.js';
import { PaginationQueryDto, ToOptionalBoolean } from './query.dto.js';

class BooleanProbeQueryDto extends PaginationQueryDto {
  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  includeVoid?: boolean;
}

@Controller('validation-probe')
class ValidationProbeController {
  @Get('items/:id')
  getItem(@Param() params: IdParamDto, @Query() query: BooleanProbeQueryDto) {
    return { params, query };
  }

  @Get('businesses/:id/assignments/:assignmentId')
  getAssignment(@Param() params: BusinessAssignmentParamsDto) {
    return params;
  }

  @Get('dashboard')
  getDashboard(@Query() query: DashboardOverviewQueryDto) {
    return query;
  }

  @Get('lodge-available')
  getLodgeAvailable(@Query() query: AvailableLodgeRoomsQueryDto) {
    return query;
  }

  @Get('invite-preview')
  getInvitePreview(@Query() query: PreviewInvitationQueryDto) {
    return query;
  }
}

describe('Param & Query DTO ValidationPipe integration', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ValidationProbeController],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('accepts prefixed IDs and UUIDs and coerces pagination and boolean query params', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/validation-probe/items/biz-a1b2c3d4e5f6?page=2&limit=25&includeVoid=false',
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      params: { id: 'biz-a1b2c3d4e5f6' },
      query: { page: 2, limit: 25, includeVoid: false },
    });
  });

  it('treats empty optional query values as undefined and validates multi-param routes', async () => {
    const emptyQueryRes = await app.inject({
      method: 'GET',
      url: '/validation-probe/items/550e8400-e29b-41d4-a716-446655440000?page=&limit=&includeVoid=',
    });
    expect(emptyQueryRes.statusCode).toBe(200);
    expect(emptyQueryRes.json()).toEqual({
      params: { id: '550e8400-e29b-41d4-a716-446655440000' },
      query: {},
    });

    const multiParamRes = await app.inject({
      method: 'GET',
      url: '/validation-probe/businesses/biz-1/assignments/asg-9',
    });
    expect(multiParamRes.statusCode).toBe(200);
    expect(multiParamRes.json()).toEqual({
      id: 'biz-1',
      assignmentId: 'asg-9',
    });
  });

  it('rejects malformed path params, non-whitelisted query keys, and invalid query values', async () => {
    const badParam = await app.inject({
      method: 'GET',
      url: '/validation-probe/items/%20%20%20',
    });
    expect(badParam.statusCode).toBe(400);

    const invalidCharsParam = await app.inject({
      method: 'GET',
      url: '/validation-probe/items/bad$id',
    });
    expect(invalidCharsParam.statusCode).toBe(400);

    const badPage = await app.inject({
      method: 'GET',
      url: '/validation-probe/items/prop-1?page=0',
    });
    expect(badPage.statusCode).toBe(400);

    const badBool = await app.inject({
      method: 'GET',
      url: '/validation-probe/items/prop-1?includeVoid=maybe',
    });
    expect(badBool.statusCode).toBe(400);

    const unknownKey = await app.inject({
      method: 'GET',
      url: '/validation-probe/items/prop-1?unexpected=1',
    });
    expect(unknownKey.statusCode).toBe(400);
  });

  it('parses comma-separated dashboard sections and rejects unknown sections', async () => {
    const okRes = await app.inject({
      method: 'GET',
      url: '/validation-probe/dashboard?sections=summary,properties,summary',
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toEqual({ sections: ['summary', 'properties'] });

    const badRes = await app.inject({
      method: 'GET',
      url: '/validation-probe/dashboard?sections=summary,unknown',
    });
    expect(badRes.statusCode).toBe(400);
  });

  it('validates required date range and invitation token queries', async () => {
    const missingDates = await app.inject({
      method: 'GET',
      url: '/validation-probe/lodge-available?checkInDate=2026-12-10',
    });
    expect(missingDates.statusCode).toBe(400);

    const validDates = await app.inject({
      method: 'GET',
      url: '/validation-probe/lodge-available?checkInDate=2026-12-10&checkOutDate=2026-12-12',
    });
    expect(validDates.statusCode).toBe(200);

    const blankToken = await app.inject({
      method: 'GET',
      url: '/validation-probe/invite-preview?token=%20%20',
    });
    expect(blankToken.statusCode).toBe(400);
  });
});
