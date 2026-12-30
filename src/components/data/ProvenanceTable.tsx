/**
 * Backward-compatibility re-export for `SourceDataTable`.
 * Retained because `DataValidationCenter.tsx` and `ThermalStressPage.tsx` still import it.
 */
import { SourceDataTable, SourceDataTableProps } from './SourceDataTable.js';

export { SourceDataTable };
export type ProvenanceTableProps = SourceDataTableProps;
export const ProvenanceTable = SourceDataTable;
export default SourceDataTable;
