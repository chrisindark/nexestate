import { buildCsvText, buildXlsxBuffer } from '../common/xlsx.util.js';
import type {
  ImportEntityType,
  ImportFileFormat,
  ImportTemplateMetadata,
} from './imports.types.js';

interface TemplateDefinition extends Omit<ImportTemplateMetadata, 'sampleCsv'> {
  sheetName: string;
  headers: string[];
  sampleRows: Array<Array<string | number | boolean | null>>;
}

const TEMPLATE_DEFINITIONS: Record<ImportEntityType, TemplateDefinition> = {
  properties: {
    entityType: 'properties',
    stepOrder: 1,
    label: 'Properties',
    description:
      'Import standalone commercial complexes, apartments, or lodges with postal codes.',
    requiredModule: 'properties',
    dependsOn: [],
    requiredColumns: ['name', 'address_line1', 'city', 'state', 'pincode'],
    optionalColumns: ['status'],
    sheetName: 'Properties',
    headers: ['name', 'address_line1', 'city', 'state', 'pincode', 'status'],
    sampleRows: [
      [
        'Greenpark Arcade',
        '14, 100 Feet Road, Indiranagar',
        'Bengaluru',
        'Karnataka',
        '560038',
        'active',
      ],
      [
        'Lakeview Residency',
        '88 Palace Road',
        'Mysuru',
        'Karnataka',
        '570001',
        'active',
      ],
    ],
  },
  buildings: {
    entityType: 'buildings',
    stepOrder: 2,
    label: 'Buildings',
    description:
      'Add blocks, wings, or towers linked by property_name (or property_id).',
    requiredModule: 'properties',
    dependsOn: ['properties'],
    requiredColumns: ['property_name', 'name'],
    optionalColumns: ['status'],
    sheetName: 'Buildings',
    headers: ['property_name', 'name', 'status'],
    sampleRows: [
      ['Greenpark Arcade', 'Main Block', 'active'],
      ['Greenpark Arcade', 'East Wing', 'active'],
    ],
  },
  spaces: {
    entityType: 'spaces',
    stepOrder: 3,
    label: 'Spaces & Units',
    description:
      'Import shops, flats, lodge rooms, or beds. Missing floors on the target building are created automatically.',
    requiredModule: 'properties',
    dependsOn: ['properties', 'buildings'],
    requiredColumns: ['property_name', 'identifier', 'space_type'],
    optionalColumns: [
      'building_name',
      'floor_number',
      'floor_name',
      'display_name',
      'area_sqft',
      'status',
      'notes',
    ],
    sheetName: 'Spaces',
    headers: [
      'property_name',
      'building_name',
      'floor_number',
      'floor_name',
      'identifier',
      'display_name',
      'space_type',
      'area_sqft',
      'status',
      'notes',
    ],
    sampleRows: [
      [
        'Greenpark Arcade',
        'Main Block',
        0,
        'Ground Floor',
        'Shop G-01',
        'Corner Retail G-01',
        'commercial_retail',
        450,
        'available',
        'Road-facing shop',
      ],
      [
        'Greenpark Arcade',
        'Main Block',
        1,
        'First Floor',
        'Flat 101',
        '2BHK Flat 101',
        'residential',
        950,
        'available',
        'East-facing residential unit',
      ],
    ],
  },
  tenants: {
    entityType: 'tenants',
    stepOrder: 4,
    label: 'Tenants',
    description:
      'Import individual residents or company tenants before linking active leases.',
    requiredModule: 'tenancy',
    dependsOn: [],
    requiredColumns: ['name'],
    optionalColumns: [
      'tenant_type',
      'phone',
      'email',
      'contact_person',
      'alternate_phone',
      'id_proof_type',
      'id_proof_number',
      'permanent_address',
      'emergency_contact_name',
      'emergency_contact_phone',
      'status',
      'notes',
    ],
    sheetName: 'Tenants',
    headers: [
      'name',
      'tenant_type',
      'phone',
      'email',
      'contact_person',
      'id_proof_type',
      'id_proof_number',
      'permanent_address',
      'status',
      'notes',
    ],
    sampleRows: [
      [
        'Rohan Kulkarni',
        'individual',
        '+91 98450 11223',
        'rohan.k@example.in',
        '',
        'Tax ID',
        'ABCDE1234F',
        'Indiranagar, Bengaluru',
        'active',
        'Long-term residential tenant',
      ],
      [
        'Kaveri Foods Pvt Ltd',
        'company',
        '+91 98450 33445',
        'accounts@kaverifoods.in',
        'Meera Nair',
        'Business Tax ID',
        '29AAACK1234F1Z5',
        'MG Road, Bengaluru',
        'active',
        'Ground-floor retail tenant',
      ],
    ],
  },
  leases: {
    entityType: 'leases',
    stepOrder: 5,
    label: 'Leases',
    description:
      'Link existing tenants and available spaces into active or draft leases with INR rent and deposits.',
    requiredModule: 'tenancy',
    dependsOn: ['properties', 'buildings', 'spaces', 'tenants'],
    requiredColumns: [
      'tenant_name',
      'property_name',
      'space_identifier',
      'start_date',
      'monthly_rent_rupees',
    ],
    optionalColumns: [
      'lease_number',
      'tenant_email',
      'tenant_phone',
      'building_name',
      'lease_type',
      'end_date',
      'security_deposit_rupees',
      'deposit_paid_rupees',
      'billing_frequency',
      'due_day',
      'billing_timing',
      'grace_period_days',
      'escalation_percent',
      'status',
      'notes',
    ],
    sheetName: 'Leases',
    headers: [
      'lease_number',
      'tenant_name',
      'tenant_phone',
      'tenant_email',
      'property_name',
      'building_name',
      'space_identifier',
      'lease_type',
      'start_date',
      'end_date',
      'monthly_rent_rupees',
      'security_deposit_rupees',
      'deposit_paid_rupees',
      'billing_frequency',
      'due_day',
      'billing_timing',
      'grace_period_days',
      'escalation_percent',
      'status',
      'notes',
    ],
    sampleRows: [
      [
        'LSE-2026-001',
        'Rohan Kulkarni',
        '+91 98450 11223',
        'rohan.k@example.in',
        'Greenpark Arcade',
        'Main Block',
        'Flat 101',
        'residential',
        '2026-04-01',
        '2027-03-31',
        22000,
        44000,
        44000,
        'monthly',
        5,
        'prepaid',
        5,
        5,
        'active',
        'Imported residential agreement',
      ],
    ],
  },
  products: {
    entityType: 'products',
    stepOrder: 6,
    label: 'POS Products',
    description:
      'Bulk upload shop SKUs, EAN/GTIN barcodes, INR prices, GST rates, and opening stock.',
    requiredModule: 'pos',
    dependsOn: [],
    requiredColumns: ['name', 'selling_price_rupees'],
    optionalColumns: [
      'sku',
      'barcode',
      'barcode_kind',
      'category',
      'brand',
      'pack_size',
      'unit',
      'hsn_sac_code',
      'cost_price_rupees',
      'mrp_rupees',
      'gst_percent',
      'tax_inclusive',
      'current_stock',
      'low_stock_threshold',
    ],
    sheetName: 'Products',
    headers: [
      'sku',
      'barcode',
      'barcode_kind',
      'name',
      'category',
      'brand',
      'pack_size',
      'unit',
      'hsn_sac_code',
      'cost_price_rupees',
      'mrp_rupees',
      'selling_price_rupees',
      'gst_percent',
      'tax_inclusive',
      'current_stock',
      'low_stock_threshold',
    ],
    sampleRows: [
      [
        'SKU-8901030700019',
        '8901030700019',
        'gtin',
        'Classic Masala Chai Pack',
        'Beverages',
        'Nilgiri Gold',
        '250g',
        'packet',
        '0902',
        95,
        140,
        130,
        5,
        'true',
        24,
        5,
      ],
      [
        'SKU-FILTER-COFFEE',
        '',
        '',
        'Artisan Filter Coffee',
        'Beverages',
        'Coorg Roast',
        '200g',
        'packet',
        '0901',
        120,
        180,
        165,
        5,
        'true',
        15,
        5,
      ],
    ],
  },
};

/** Union of every template column — used to auto-select the data sheet in multi-sheet workbooks. */
export const IMPORT_HEADER_HINTS: string[] = Array.from(
  new Set(Object.values(TEMPLATE_DEFINITIONS).flatMap((def) => def.headers)),
);

export function listImportTemplates(
  enabledModules?: string[],
): ImportTemplateMetadata[] {
  const allowed =
    Array.isArray(enabledModules) && enabledModules.length > 0
      ? new Set(enabledModules)
      : null;

  return Object.values(TEMPLATE_DEFINITIONS)
    .filter((def) => !allowed || allowed.has(def.requiredModule))
    .sort((a, b) => a.stepOrder - b.stepOrder)
    .map((def) => ({
      entityType: def.entityType,
      stepOrder: def.stepOrder,
      label: def.label,
      description: def.description,
      requiredModule: def.requiredModule,
      dependsOn: def.dependsOn,
      requiredColumns: def.requiredColumns,
      optionalColumns: def.optionalColumns,
      sampleCsv: buildCsvText(def.headers, def.sampleRows),
    }));
}

export function getImportTemplateMeta(
  entityType: ImportEntityType,
): ImportTemplateMetadata {
  const def = TEMPLATE_DEFINITIONS[entityType];
  return {
    entityType: def.entityType,
    stepOrder: def.stepOrder,
    label: def.label,
    description: def.description,
    requiredModule: def.requiredModule,
    dependsOn: def.dependsOn,
    requiredColumns: def.requiredColumns,
    optionalColumns: def.optionalColumns,
    sampleCsv: buildCsvText(def.headers, def.sampleRows),
  };
}

export function buildImportTemplateFile(
  entityType: ImportEntityType,
  format: ImportFileFormat,
): { filename: string; contentType: string; data: Buffer } {
  const def = TEMPLATE_DEFINITIONS[entityType];
  if (format === 'xlsx') {
    return {
      filename: `nexestate-${entityType}-template.xlsx`,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      data: buildXlsxBuffer([
        {
          name: def.sheetName,
          headers: def.headers,
          rows: def.sampleRows,
        },
      ]),
    };
  }

  const csv = buildCsvText(def.headers, def.sampleRows);
  return {
    filename: `nexestate-${entityType}-template.csv`,
    contentType: 'text/csv; charset=utf-8',
    data: Buffer.from(csv, 'utf8'),
  };
}
