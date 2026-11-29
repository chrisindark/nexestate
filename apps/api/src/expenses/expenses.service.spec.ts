import { Test, TestingModule } from '@nestjs/testing';
import { ExpensesService } from './expenses.service.js';
import { DatabaseModule } from '../database/database.module.js';

describe('ExpensesService', () => {
  let service: ExpensesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [DatabaseModule],
      providers: [ExpensesService],
    }).compile();

    service = module.get<ExpensesService>(ExpensesService);
  });

  it('should retrieve seeded expenses for biryani kitchen', async () => {
    const expenses = await service.getExpenses('org-default', 'biz-biryani');
    expect(expenses.length).toBeGreaterThan(0);
    expect(expenses.some((e) => e.category === 'RAW_INGREDIENTS')).toBe(true);
  });

  it('should calculate day-end reconciliation correctly', async () => {
    const today = new Date().toISOString().split('T')[0];
    const reconciliation = await service.getDayEndReconciliation(
      'org-default',
      'biz-biryani',
      today,
      100000,
    );

    expect(reconciliation.businessId).toBe('biz-biryani');
    expect(reconciliation.date).toBe(today);
    expect(reconciliation.netCashTodayPaise).toBeDefined();
    expect(reconciliation.summaryFormatted.netCashToday).toBeDefined();
    expect(reconciliation.summaryFormatted.expectedCashInDrawer).toBeDefined();
    expect(reconciliation.summaryFormatted.openingCash).toBe('₹1,000.00');

    // Also verify default 0 float (today's transactions only)
    const todayOnly = await service.getDayEndReconciliation(
      'org-default',
      'biz-biryani',
      today,
    );
    expect(todayOnly.openingCashPaise).toBe(0);
    expect(todayOnly.summaryFormatted.openingCash).toBe('₹0.00');
    expect(todayOnly.expectedCashInDrawerPaise).toBe(todayOnly.netCashTodayPaise);
  });
});
