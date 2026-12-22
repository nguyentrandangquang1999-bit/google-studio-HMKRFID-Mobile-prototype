/**
 * PHASE 08 — CROSS-MODULE SKU CARD UPPER-RIGHT CHEVRON STANDARD
 *
 * Verifies across all SKU-grouped workflows (P1, P2, P3, P5, P7, P10):
 * 1. Every SKU card renders ChevronRight in the upper-right corner of Row 1
 *    (flex items-start justify-between ... data-sku-card-chevron="upper-right").
 * 2. Legacy bottom-right SKU card chevrons (e.g. P3 next to "{count} EPC" or
 *    P10 cancelled SKU cards "Xem chi tiết →") are completely removed.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

console.log('=== PHASE 08 — CROSS-MODULE SKU CARD UPPER-RIGHT CHEVRON TESTS ===');

// 1. P1 Chuyển hàng (GroupedEpcResultCard.tsx)
{
  const p1Card = readSource(
    'src/modules/transfer-out/components/GroupedEpcResultCard.tsx'
  );
  assert.ok(p1Card.includes("import { ChevronRight } from 'lucide-react';"));
  assert.ok(p1Card.includes('data-sku-card-chevron="upper-right"'));
  const chevronIdx = p1Card.indexOf('data-sku-card-chevron="upper-right"');
  const productNameIdx = p1Card.indexOf('{group.skuName}');
  assert.ok(
    chevronIdx !== -1 && chevronIdx < productNameIdx,
    'P1 GroupedEpcResultCard must render ChevronRight in Row 1 (above product name & quantity rows)'
  );
  console.log('  ✓ T01: P1 GroupedEpcResultCard renders upper-right ChevronRight');
}

// 2. P2 Nhận hàng (ReceivingGroupedSkuCard.tsx + UNSCANNED drill-down)
{
  const p2Card = readSource(
    'src/modules/transfer-in/components/ReceivingGroupedSkuCard.tsx'
  );
  assert.ok(p2Card.includes("import { ChevronRight } from 'lucide-react';"));
  assert.ok(p2Card.includes('data-sku-card-chevron="upper-right"'));
  const chevronIdx = p2Card.indexOf('data-sku-card-chevron="upper-right"');
  const expectedRowIdx = p2Card.indexOf('Dự kiến:');
  assert.ok(
    chevronIdx !== -1 && chevronIdx < expectedRowIdx,
    'P2 ReceivingGroupedSkuCard must render ChevronRight in upper-right header row (above quantity rows)'
  );
  console.log('  ✓ T02: P2 ReceivingGroupedSkuCard renders upper-right ChevronRight');
}

// 3. P3 Chuyển vị trí (LocationTransferResultPanel.tsx — moved from bottom-right to upper-right)
{
  const p3Panel = readSource(
    'src/modules/location-transfer/components/LocationTransferResultPanel.tsx'
  );
  const matches = p3Panel.match(/data-sku-card-chevron="upper-right"/g) ?? [];
  assert.equal(
    matches.length,
    3,
    'P3 LocationTransferResultPanel must render upper-right ChevronRight on Unscanned, Valid, and Invalid drill-down SKU cards'
  );
  assert.equal(
    p3Panel.includes('<span>{group.validCount} EPC</span>\n                        <ChevronRight'),
    false,
    'P3 Valid SKU card must NOT render bottom-right ChevronRight next to validCount EPC'
  );
  assert.equal(
    p3Panel.includes('<span>{group.invalidCount} EPC</span>\n                        <ChevronRight'),
    false,
    'P3 Invalid SKU card must NOT render bottom-right ChevronRight next to invalidCount EPC'
  );
  console.log(
    '  ✓ T03: P3 LocationTransferResultPanel moved ChevronRight from bottom-right to upper-right on Valid & Invalid SKU cards'
  );
}

// 4. P5 Kiểm kê (StocktakeGroupedSkuCard.tsx — added upper-right ChevronRight across Scan Result, Detail, Create Preview, and Summary)
{
  const p5Card = readSource(
    'src/modules/stocktake/components/StocktakeGroupedSkuCard.tsx'
  );
  assert.ok(p5Card.includes('ChevronRight'));
  assert.ok(p5Card.includes('data-sku-card-chevron="upper-right"'));
  const chevronIdx = p5Card.indexOf('data-sku-card-chevron="upper-right"');
  const qtySectionIdx = p5Card.indexOf('{/* Quantity Rows */}');
  assert.ok(
    chevronIdx !== -1 && chevronIdx < qtySectionIdx,
    'P5 StocktakeGroupedSkuCard must render ChevronRight in upper-right header row (above Quantity Rows)'
  );
  console.log('  ✓ T04: P5 StocktakeGroupedSkuCard renders upper-right ChevronRight');
}

// 5. P7 Xuất hủy (DisposalGroupedSkuCard.tsx + DisposalDocumentDetailScreen.tsx Invalid SKU cards)
{
  const p7ValidCard = readSource(
    'src/modules/epc-disposal/components/DisposalGroupedSkuCard.tsx'
  );
  const p7Detail = readSource(
    'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx'
  );
  assert.ok(p7ValidCard.includes('data-sku-card-chevron="upper-right"'));
  assert.ok(p7Detail.includes('data-sku-card-chevron="upper-right"'));
  assert.equal(p7Detail.includes('Xem chi tiết'), false);
  console.log(
    '  ✓ T05: P7 Disposal Valid & Invalid SKU cards both render upper-right ChevronRight'
  );
}

// 6. P10 Nhập hàng (SupplierReceivingEditorScreen.tsx — Completed, Cancelled, Active RFID & Non-RFID SKU cards)
{
  const p10Editor = readSource(
    'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx'
  );
  const matches = p10Editor.match(/data-sku-card-chevron="upper-right"/g) ?? [];
  assert.ok(
    matches.length >= 5,
    'P10 SupplierReceivingEditorScreen must render upper-right ChevronRight across Completed, Cancelled, Active RFID, and Non-RFID SKU cards'
  );
  assert.equal(
    p10Editor.includes('Xem chi tiết →'),
    false,
    'P10 Cancelled SKU cards must NOT render duplicate bottom-right "Xem chi tiết →"'
  );
  console.log(
    '  ✓ T06: P10 SupplierReceivingEditorScreen renders upper-right ChevronRight across all SKU cards'
  );
}

console.log('\nALL 6 CROSS-MODULE UPPER-RIGHT SKU CARD CHEVRON TESTS PASSED!');
