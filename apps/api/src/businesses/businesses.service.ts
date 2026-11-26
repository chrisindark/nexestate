import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { Business, Space } from '../common/types.js';

@Injectable()
export class BusinessesService {
  constructor(private readonly db: DatabaseService) {}

  getAllBusinesses(): Business[] {
    return this.db.getBusinesses();
  }

  getBusinessById(id: string): Business {
    const biz = this.db.getBusinessById(id);
    if (!biz) {
      throw new NotFoundException(`Business with ID '${id}' not found`);
    }
    return biz;
  }

  getAllSpaces(): Space[] {
    return this.db.getSpaces();
  }
}
