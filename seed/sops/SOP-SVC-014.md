---
sop_id: SOP-SVC-014
title: Mast height encoder replacement (Raymond 7500)
process: service
fault_codes: [E-221]
models: [7500-R45TT]
status: DRAFT (placeholder until the team's SOP authors replace it)
---

# SOP-SVC-014 Mast height encoder replacement

**DRAFT** | Class prototype. Use this procedure for simulated service orders only.

## Applies to

Raymond 7500 reach trucks, model 7500-R45TT, with a reported mast height encoder fault. Match the equipment ID and model on the fault report to the service order.

## Symptoms and fault code

The iWAREHOUSE event E-221 means the mast height encoder signal was lost. The display may lose its height reading or disable height selection. Record when the fault occurred and whether the battery had just been changed.

## Safety

1. Remove the truck from service for inspection. Keep the load off the forks and the work area clear.
2. Follow the site's lockout/tagout procedure, including battery disconnect and verification of zero energy. Keep the truck isolated until an authorized technician releases it for testing.

## Diagnosis

1. Check whether E-221 is active or has repeated in the last 24 hours. An isolated event after a battery change does not call for a replacement if it clears and stays clear.
2. Inspect the encoder connector at the mast base for damage or moisture. Record any connector or harness defect before ordering parts.
3. If the connector and harness are sound and E-221 returns, list the mast height encoder as the likely failed component.

## Parts

- 1 x RY-ENC-221 mast height encoder

## Replacement procedure

1. Confirm the replacement part number and document the existing connector and cable routing.
2. Replace the encoder using the approved model-specific service instructions. Check the connection and restore the guards before releasing isolation for testing.

## Verification

1. Recalibrate mast height and run three full lift cycles in the designated test area.
2. Confirm the height reading stays stable and E-221 does not recur for 15 minutes. Record the result before release.

## Labor standard

- Standard labor: 2.0 hours
- Priority: 2. The demo assumes floor-level picks only when height selection is disabled.
