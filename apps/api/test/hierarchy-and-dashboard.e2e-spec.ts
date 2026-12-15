import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { OrganizationsService } from '../src/organizations/organizations.service.js';

describe('Phase 1 - Property Hierarchy, Businesses & Dashboard (e2e)', () => {
  let app: NestFastifyApplication;
  const testOrgId = `org-test-${Date.now()}`;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.setGlobalPrefix('api');
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: '1',
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    // Ensure test organization exists in organizations table
    await app
      .get(OrganizationsService)
      .ensureOrganization(testOrgId, 'Test Portfolio');
  });

  afterAll(async () => {
    try {
      const db = app.get(DatabaseService);
      await db.tenantQuery(
        testOrgId,
        'DELETE FROM organizations WHERE id = $1',
        [testOrgId],
      );
    } catch {
      // ignore cleanup error
    }
    await app.close();
  });

  let propertyId: string;
  let buildingId: string;
  let floorId: string;
  let _space1Id: string;
  let space2Id: string;
  let businessId: string;
  let assignmentId: string;

  it('1. GET /api/v1/dashboard/summary - returns 0 counts for fresh organization', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('x-organization-id', testOrgId)
      .expect(200);

    expect(res.body.totalProperties).toBe(0);
    expect(res.body.totalBuildings).toBe(0);
    expect(res.body.totalFloors).toBe(0);
    expect(res.body.totalSpaces).toBe(0);
    expect(res.body.totalBusinesses).toBe(0);
    expect(res.body.spacesByStatus.available).toBe(0);
    expect(res.body.spacesByStatus.occupied).toBe(0);
  });

  it('1b. GET /api/v1/dashboard/overview - returns only requested sections in one response', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview?sections=summary,properties')
      .set('x-organization-id', testOrgId)
      .expect(200);

    expect(Object.keys(res.body).sort()).toEqual(['properties', 'summary']);
    expect(res.body.summary.totalProperties).toBe(0);
    expect(Array.isArray(res.body.properties)).toBe(true);
  });

  it('1c. GET /api/v1/dashboard/overview - rejects unknown sections', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview?sections=summary,unknown')
      .set('x-organization-id', testOrgId)
      .expect(400);
  });

  it('2. POST /api/v1/properties - creates a property with valid PIN code', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('x-organization-id', testOrgId)
      .send({
        name: 'Nexus Commercial Plaza',
        addressLine1: '88 Brigade Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560025',
      })
      .expect(201);

    expect(res.body.id).toBeDefined();
    expect(res.body.name).toBe('Nexus Commercial Plaza');
    expect(res.body.pincode).toBe('560025');
    propertyId = res.body.id;
  });

  it('3. POST /api/v1/properties - rejects invalid Indian pincode', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('x-organization-id', testOrgId)
      .send({
        name: 'Invalid Pincode Property',
        addressLine1: 'Some Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: 'ABC123',
      })
      .expect(400);
  });

  it('4. POST /api/v1/properties/:id/buildings - creates building under property', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/buildings`)
      .set('x-organization-id', testOrgId)
      .send({
        name: 'North Wing Commercial',
        status: 'active',
      })
      .expect(201);

    expect(res.body.id).toBeDefined();
    expect(res.body.propertyId).toBe(propertyId);
    buildingId = res.body.id;
  });

  it('5. POST /api/v1/buildings/:id/floors - creates floor with sort order', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/buildings/${buildingId}/floors`)
      .set('x-organization-id', testOrgId)
      .send({
        floorNumber: 0,
        name: 'Ground Floor',
        sortOrder: 0,
      })
      .expect(201);

    expect(res.body.id).toBeDefined();
    expect(res.body.floorNumber).toBe(0);
    expect(res.body.name).toBe('Ground Floor');
    floorId = res.body.id;
  });

  it('6. POST /api/v1/floors/:id/spaces - creates multiple spaces', async () => {
    // Space 1: Retail Shop
    const res1 = await request(app.getHttpServer())
      .post(`/api/v1/floors/${floorId}/spaces`)
      .set('x-organization-id', testOrgId)
      .send({
        identifier: 'Shop G-01',
        displayName: 'Corner Retail Store',
        spaceType: 'commercial_retail',
        areaSqFt: 450,
        notes: 'Facing main avenue',
      })
      .expect(201);

    expect(res1.body.identifier).toBe('Shop G-01');
    expect(res1.body.status).toBe('available');
    _space1Id = res1.body.id;

    // Space 2: Eatery / Food
    const res2 = await request(app.getHttpServer())
      .post(`/api/v1/floors/${floorId}/spaces`)
      .set('x-organization-id', testOrgId)
      .send({
        identifier: 'Shop G-02',
        displayName: 'Food & Beverage Space',
        spaceType: 'commercial_food',
        areaSqFt: 600,
      })
      .expect(201);

    expect(res2.body.identifier).toBe('Shop G-02');
    expect(res2.body.status).toBe('available');
    space2Id = res2.body.id;

    // Space with duplicate identifier on same floor should be rejected
    await request(app.getHttpServer())
      .post(`/api/v1/floors/${floorId}/spaces`)
      .set('x-organization-id', testOrgId)
      .send({
        identifier: 'Shop G-01',
        displayName: 'Duplicate Shop',
        spaceType: 'commercial_retail',
      })
      .expect(409);
  });

  it('7. POST /api/v1/businesses - registers a business on the property', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/businesses')
      .set('x-organization-id', testOrgId)
      .send({
        name: 'Venkateshwara Coffee & Refreshments',
        businessType: 'food_beverage',
        contactName: 'Narayana Swamy',
        contactPhone: '+91 98450 99887',
      })
      .expect(201);

    expect(res.body.id).toBeDefined();
    expect(res.body.name).toBe('Venkateshwara Coffee & Refreshments');
    businessId = res.body.id;
  });

  it('8. POST /api/v1/businesses/:id/assignments - assigns space to business', async () => {
    const today = new Date().toISOString().split('T')[0];

    const res = await request(app.getHttpServer())
      .post(`/api/v1/businesses/${businessId}/assignments`)
      .set('x-organization-id', testOrgId)
      .send({
        spaceId: space2Id,
        startDate: today,
        assignmentType: 'lease',
      })
      .expect(201);

    expect(res.body.assignedSpaces.length).toBe(1);
    expect(res.body.assignedSpaces[0].id).toBe(space2Id);
    assignmentId = res.body.assignedSpaces[0].assignmentId;

    // Verify space status is now occupied
    const spaceRes = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space2Id}`)
      .set('x-organization-id', testOrgId)
      .expect(200);

    expect(spaceRes.body.status).toBe('occupied');
    expect(spaceRes.body.assignedBusiness.id).toBe(businessId);

    // Verify assigning an already assigned space fails with 409 Conflict
    await request(app.getHttpServer())
      .post(`/api/v1/businesses/${businessId}/assignments`)
      .set('x-organization-id', testOrgId)
      .send({
        spaceId: space2Id,
        startDate: today,
      })
      .expect(409);
  });

  it('9. GET /api/v1/dashboard/summary - reflects live accurate metrics from database', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('x-organization-id', testOrgId)
      .expect(200);

    expect(res.body.totalProperties).toBe(1);
    expect(res.body.totalBuildings).toBe(1);
    expect(res.body.totalFloors).toBe(1);
    expect(res.body.totalSpaces).toBe(2);
    expect(res.body.totalBusinesses).toBe(1);
    expect(res.body.spacesByStatus.available).toBe(1);
    expect(res.body.spacesByStatus.occupied).toBe(1);
    expect(res.body.spacesByType.commercial_retail).toBe(1);
    expect(res.body.spacesByType.commercial_food).toBe(1);
  });

  it('10. POST /api/v1/businesses/:id/assignments/:assignmentId/terminate - returns space to available', async () => {
    const res = await request(app.getHttpServer())
      .post(
        `/api/v1/businesses/${businessId}/assignments/${assignmentId}/terminate`,
      )
      .set('x-organization-id', testOrgId)
      .expect(201);

    expect(res.body.assignedSpaces.length).toBe(0);

    // Verify space status reverted to available
    const spaceRes = await request(app.getHttpServer())
      .get(`/api/v1/spaces/${space2Id}`)
      .set('x-organization-id', testOrgId)
      .expect(200);

    expect(spaceRes.body.status).toBe('available');
    expect(spaceRes.body.assignedBusiness).toBeNull();
  });
});
