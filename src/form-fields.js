/**
 * Form-field description helpers.
 *
 * pdf.js renders and edits AcroForm widgets, but it only exposes field objects
 * for grouped widgets. pdf-lib can enumerate every field (name, type, value,
 * page, rectangle), so the form panel is built from pdf-lib and the pdf.js DOM
 * is used only to focus the matching widget.
 *
 * Everything here is pure: it takes a pdf-lib PDFForm plus its pages and
 * returns plain JSON-safe descriptors.
 */
import {
  PDFButton,
  PDFCheckBox,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFSignature,
  PDFTextField,
} from "./vendor/pdf-lib/pdf-lib.esm.min.js";

export const FORM_FIELD_TYPES = Object.freeze({
  TEXT: "text",
  CHECKBOX: "checkbox",
  RADIO: "radio",
  DROPDOWN: "dropdown",
  OPTIONLIST: "optionlist",
  BUTTON: "button",
  SIGNATURE: "signature",
  UNKNOWN: "unknown",
});

/** Human labels used by the form panel and status messages. */
export const FORM_FIELD_LABELS = Object.freeze({
  text: "Text",
  checkbox: "Checkbox",
  radio: "Radio",
  dropdown: "Dropdown",
  optionlist: "List",
  button: "Button",
  signature: "Signature",
  unknown: "Field",
});

/** Classifies a pdf-lib field without relying on minified constructor names. */
export function fieldTypeOf(field) {
  if (field instanceof PDFTextField) return FORM_FIELD_TYPES.TEXT;
  if (field instanceof PDFCheckBox) return FORM_FIELD_TYPES.CHECKBOX;
  if (field instanceof PDFRadioGroup) return FORM_FIELD_TYPES.RADIO;
  if (field instanceof PDFDropdown) return FORM_FIELD_TYPES.DROPDOWN;
  if (field instanceof PDFOptionList) return FORM_FIELD_TYPES.OPTIONLIST;
  if (field instanceof PDFButton) return FORM_FIELD_TYPES.BUTTON;
  if (field instanceof PDFSignature) return FORM_FIELD_TYPES.SIGNATURE;
  return FORM_FIELD_TYPES.UNKNOWN;
}

function safeCall(fn, fallback) {
  try {
    const value = fn();
    return value === undefined ? fallback : value;
  } catch (_) {
    return fallback;
  }
}

/** Normalized, JSON-safe value for one field. */
export function fieldValueOf(field, type = fieldTypeOf(field)) {
  switch (type) {
    case FORM_FIELD_TYPES.TEXT:
      return safeCall(() => field.getText(), "") ?? "";
    case FORM_FIELD_TYPES.CHECKBOX:
      return Boolean(safeCall(() => field.isChecked(), false));
    case FORM_FIELD_TYPES.RADIO:
      return safeCall(() => field.getSelected(), "") ?? "";
    case FORM_FIELD_TYPES.DROPDOWN:
    case FORM_FIELD_TYPES.OPTIONLIST: {
      const selected = safeCall(() => field.getSelected(), []);
      return Array.isArray(selected) ? selected : [];
    }
    default:
      // Buttons and signatures carry no fillable value.
      return null;
  }
}

function optionsOf(field, type) {
  if (
    type !== FORM_FIELD_TYPES.DROPDOWN &&
    type !== FORM_FIELD_TYPES.OPTIONLIST &&
    type !== FORM_FIELD_TYPES.RADIO
  ) {
    return null;
  }
  const options = safeCall(() => field.getOptions(), null);
  return Array.isArray(options) ? options.slice() : null;
}

function pageNumberFor(widget, pages) {
  const ref = safeCall(() => widget.P(), null);
  if (!ref) return 0;
  const index = pages.findIndex(
    (page) => page.ref && page.ref.objectNumber === ref.objectNumber
  );
  return index >= 0 ? index + 1 : 0;
}

function rectFor(widget) {
  const rect = safeCall(() => widget.getRectangle(), null);
  if (!rect) return null;
  const { x, y, width, height } = rect;
  if (![x, y, width, height].every((value) => Number.isFinite(value))) {
    return null;
  }
  return { x, y, width, height };
}

/** Widgets belonging to a field, flattened across radio groups and lists. */
function widgetsOf(field) {
  const acroField = field.acroField;
  if (!acroField || typeof acroField.getWidgets !== "function") return [];
  return acroField.getWidgets() || [];
}

/**
 * Describes every field in a pdf-lib form.
 *
 * Returns an array of
 * `{ name, type, value, options, page, readOnly, required, rect }`,
 * sorted by page then name so the panel order is stable. Badly formed fields
 * are kept with `error` set instead of aborting the whole scan.
 */
export function describeFormFields(form, pages = []) {
  if (!form || typeof form.getFields !== "function") return [];
  const descriptors = [];
  for (const field of form.getFields()) {
    const type = fieldTypeOf(field);
    const widgets = widgetsOf(field);
    const first = widgets[0] || null;
    const descriptor = {
      name: safeCall(() => field.getName(), "") || "(unnamed)",
      type,
      label: FORM_FIELD_LABELS[type] || FORM_FIELD_LABELS.unknown,
      value: fieldValueOf(field, type),
      options: optionsOf(field, type),
      page: first ? pageNumberFor(first, pages) : 0,
      readOnly: Boolean(safeCall(() => field.isReadOnly(), false)),
      required: Boolean(safeCall(() => field.isRequired(), false)),
      rect: first ? rectFor(first) : null,
    };
    if (descriptor.value === null && type !== FORM_FIELD_TYPES.BUTTON && type !== FORM_FIELD_TYPES.SIGNATURE) {
      descriptor.error = "This field's value could not be read.";
    }
    descriptors.push(descriptor);
  }
  descriptors.sort((a, b) => {
    const pageDelta = (a.page || 0) - (b.page || 0);
    return pageDelta !== 0 ? pageDelta : a.name.localeCompare(b.name);
  });
  return descriptors;
}

/** Collapses descriptors into `{ fieldName: value }` for JSON export. */
export function formDataFromFields(descriptors) {
  const data = {};
  for (const field of descriptors || []) {
    if (field.type === FORM_FIELD_TYPES.BUTTON || field.type === FORM_FIELD_TYPES.SIGNATURE) {
      continue;
    }
    data[field.name] = field.value;
  }
  return data;
}

/** True when at least one descriptor can be filled. */
export function hasFillableFields(descriptors) {
  return (descriptors || []).some(
    (field) =>
      field.type !== FORM_FIELD_TYPES.BUTTON &&
      field.type !== FORM_FIELD_TYPES.SIGNATURE
  );
}

/** Short, single-line preview used by the form list. */
export function formatFieldValue(field) {
  if (!field) return "";
  if (field.error) return field.error;
  if (field.type === FORM_FIELD_TYPES.CHECKBOX) {
    return field.value ? "Checked" : "Unchecked";
  }
  if (Array.isArray(field.value)) {
    return field.value.length ? field.value.join(", ") : "—";
  }
  if (field.value === null || field.value === "") return "—";
  return String(field.value);
}
