import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHello(): string {
    return 'Hello World!';
  }

  getHealth() {
    return {
      status: 'ok',
      service: 'nexestate-api',
      version: '0.0.1',
      timestamp: new Date().toISOString(),
    };
  }
}
