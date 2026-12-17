import type {
  CustomFieldDefinitionDTO,
  VehicleCustomFieldDTO,
  VehicleFormFieldDTO,
  VehicleRow,
} from './db.ts';
import {
  buildTemplateExcelBytes,
  buildVehiclesExcelBytes,
  parseVehiclesExcelBytes,
  type ExcelParseResult,
  type ParsedVehicleImportRow,
} from '../src/utils/excelCodec.ts';

export type ParsedVehicleImport = ParsedVehicleImportRow;
export type { ExcelParseResult };

export function parseVehiclesExcelBuffer(
  buffer: Buffer,
  formFieldsOrDefs: Array<CustomFieldDefinitionDTO | VehicleFormFieldDTO> = []
): ExcelParseResult {
  return parseVehiclesExcelBytes(new Uint8Array(buffer), formFieldsOrDefs);
}

export function buildVehiclesExcelBuffer(
  vehicles: Array<
    VehicleRow & { statusLabel?: string; custom_fields?: VehicleCustomFieldDTO[] }
  >,
  formFields: Array<CustomFieldDefinitionDTO | VehicleFormFieldDTO> = []
): Buffer {
  return Buffer.from(buildVehiclesExcelBytes(vehicles, formFields));
}

export function buildTemplateExcelBuffer(
  formFields: Array<CustomFieldDefinitionDTO | VehicleFormFieldDTO> = []
): Buffer {
  return Buffer.from(buildTemplateExcelBytes(formFields));
}
