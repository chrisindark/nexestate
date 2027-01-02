'use client';

import React from 'react';
import { DormitoryPage } from '@nexestate/pms-ui';
import { PmsAppShell } from '../../../components/PmsShell';

export default function DormitoryRoutePage() {
  return (
    <PmsAppShell hasOwnMain>
      <DormitoryPage />
    </PmsAppShell>
  );
}
