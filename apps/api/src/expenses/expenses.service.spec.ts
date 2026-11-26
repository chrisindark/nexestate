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

  it('should retrieve seeded expenses for biryani kitchen', () => {
    const expenses = service.getExpenses('biz-biryani');
    expect(expenses.length).toBeGreaterThan(0);
    expect(expenses.some((e) => e.category === 'RAW_INGREDIENTS')).toBe(true);
  });

  it('should calculate day-end reconciliation correctly', () => {
    const today = new Date().toISOString().split('T')[0];
    const reconciliation = service.getDayEndReconciliation('biz-biryani', today);

    expect(reconciliation.businessId).toBe('biz-biryani');
    expect(reconciliation.date).toBe(today);
    expect(reconciliation.summaryFormatted.expectedCashInDrawer).toBeDefined();
    expect(reconciliation.summaryFormatted.openingCash).toBe('₹1,000.00');
  });
});
