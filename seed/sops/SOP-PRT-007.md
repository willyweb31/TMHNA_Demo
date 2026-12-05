---
sop_id: SOP-PRT-007
title: Line-side bin replenishment
process: parts
fault_codes: []
models: []
status: DRAFT (placeholder until the team's SOP authors replace it)
---

# SOP-PRT-007 Line-side bin replenishment

**Applies to:** Kanban bins on assembly lines at Greene NY (GRN1).

## Trigger
A bin sensor reports quantity on hand below the bin's reorder point (stored as the reorder point on the plant's DC01 stock record).

## Action
1. Reserve a standard replenishment quantity from DC01 (30 units for RY-HH-0310).
2. Dispatch an AMR mission to deliver to the line.
3. No approval is needed when the reservation is within the auto limit set in the gate rules.

## Exceptions
If DC01 does not have the quantity, raise a purchase requisition to the material's supplier. Purchase requisitions always need a human approver.
