'use client';

import React from 'react';
import { LodgePage } from '@nexestate/pms-ui';
import { PmsAppShell } from '../../../components/PmsShell';

export default function LodgeRoutePage() {
  return (
    <PmsAppShell hasOwnMain>
      <LodgePage />
    </PmsAppShell>
  );
}
