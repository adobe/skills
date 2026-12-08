import { BodySectionConverter } from './body-sections.mjs';
import { normalizeIsoDate } from '../../core/value-patterns.mjs';

export const JSON_SCHEMA_DRAFT_2020_12 = 'https://json-schema.org/draft/2020-12/schema';
export const SHARED_METADATA_REF = 'https://headless.adobe.net/schemas/shared/metadata/versions/1.0.0';
export const SHARED_IMAGE_REF = 'https://headless.adobe.net/schemas/shared/image/versions/1.1.0';
export const SHARED_FILE_REF = 'https://headless.adobe.net/schemas/shared/file/versions/1.1.0';
export const MAX_INLINE_NESTED_ENTRIES = 8;
export const MIN_SPLIT_OBJECT_FIELDS = 2;

const URL_PATTERN = '^https?://.+';

function toSlug(raw, fallback) {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

function toTitleCase(raw) {
  return String(raw || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b[a-z]/g, (character) => character.toUpperCase())
    .trim();
}

function singularizeTitle(title) {
  const trimmed = String(title || '').trim();
  if (/ies$/i.test(trimmed) && trimmed.length > 3) {
    return `${trimmed.slice(0, -3)}y`;
  }
  if (/s$/i.test(trimmed) && !/ss$/i.test(trimmed) && trimmed.length > 2) {
    return trimmed.slice(0, -1);
  }
  return `${trimmed} Item`;
}

function extractSlugFromDetailUnit(detailUnit) {
  if (!detailUnit) {
    return undefined;
  }
  if (typeof detailUnit.pageUrl === 'string' && detailUnit.pageUrl.trim() !== '') {
    try {
      const pathname = new URL(detailUnit.pageUrl).pathname;
      const segments = pathname.split('/').filter(Boolean);
      if (segments.length > 0) {
        return toSlug(segments[segments.length - 1], undefined);
      }
    } catch {
      // Fall back to pageSlug below when URL is relative or malformed.
    }
  }
  if (typeof detailUnit.pageSlug === 'string' && detailUnit.pageSlug.trim() !== '') {
    const parts = detailUnit.pageSlug.split('__').filter(Boolean);
    return toSlug(parts[parts.length - 1], undefined);
  }
  return undefined;
}

export class NestedListSplitter {
  constructor({
    maxInlineEntries = MAX_INLINE_NESTED_ENTRIES,
    minObjectFields = MIN_SPLIT_OBJECT_FIELDS,
  } = {}) {
    this.maxInlineEntries = maxInlineEntries;
    this.minObjectFields = minObjectFields;
  }

  partitionFields(fields, items) {
    const inlineFields = [];
    const splitDefinitions = [];

    for (const field of fields) {
      if (this.shouldSplitField(field, items)) {
        splitDefinitions.push(field);
      } else {
        inlineFields.push(field);
      }
    }

    return { inlineFields, splitDefinitions };
  }

  shouldSplitField(field, items) {
    if (field.kind !== 'object-list') {
      return false;
    }
    const itemFields = field.itemFields || [];
    if (itemFields.length < this.minObjectFields) {
      return false;
    }
    return items.some((item) => {
      const slot = item.slotValues?.[field.slotId || field.key];
      return Array.isArray(slot?.value) && slot.value.length > this.maxInlineEntries;
    });
  }
}

export class SchemaBuilder {
  buildDocumentSchema({ title, fields }) {
    const dataProperties = {};
    const requiredKeys = [];
    const definitions = {};

    for (const field of fields) {
      dataProperties[field.key] = this.buildFieldSchema(field, definitions);
      if (field.required === true) {
        requiredKeys.push(field.key);
      }
    }

    const dataSchema = {
      type: 'object',
      title: `${title} Data`,
      properties: dataProperties,
      additionalProperties: false,
    };
    if (requiredKeys.length > 0) {
      dataSchema.required = requiredKeys;
    }

    const documentSchema = {
      $schema: JSON_SCHEMA_DRAFT_2020_12,
      type: 'object',
      title,
      properties: {
        metadata: {
          title: 'Metadata',
          $ref: SHARED_METADATA_REF,
        },
        data: dataSchema,
      },
      required: ['metadata', 'data'],
      additionalProperties: false,
    };

    if (Object.keys(definitions).length > 0) {
      documentSchema.$defs = definitions;
    }

    return documentSchema;
  }

  buildFieldSchema(field, definitions) {
    const title = field.title || toTitleCase(field.key);
    const baseMeta = { title };
    if (field.description) {
      baseMeta.description = field.description;
    }

    switch (field.kind) {
      case 'image':
        return { ...baseMeta, $ref: SHARED_IMAGE_REF };
      case 'file':
        return { ...baseMeta, $ref: SHARED_FILE_REF };
      case 'long-text':
        return { type: 'string', ...baseMeta, 'x-semantic-type': 'long-text' };
      case 'rich-text':
        return { type: 'string', ...baseMeta, 'x-semantic-type': 'rich-text' };
      case 'body-sections': {
        definitions.BodySection = {
          type: 'object',
          title: 'Body Section',
          properties: {
            text: { type: 'string', title: 'Text', 'x-semantic-type': 'rich-text' },
            image: { title: 'Image', $ref: SHARED_IMAGE_REF },
            file: { title: 'File', $ref: SHARED_FILE_REF },
          },
          additionalProperties: false,
        };
        return {
          type: 'array',
          ...baseMeta,
          items: { title: 'Body Section', $ref: '#/$defs/BodySection' },
        };
      }
      case 'date':
      case 'date-time':
      case 'time':
        return { type: 'string', ...baseMeta, format: field.kind };
      case 'number':
      case 'integer':
      case 'boolean':
        return { type: field.kind, ...baseMeta };
      case 'enum':
        return { type: 'string', ...baseMeta, enum: [...(field.enumValues || [])] };
      case 'url':
      case 'video-link':
        return { type: 'string', ...baseMeta, pattern: field.pattern || URL_PATTERN };
      case 'string-list': {
        const itemSchema = {
          type: 'string',
          title: field.itemTitle || singularizeTitle(title),
        };
        if (Array.isArray(field.enumValues) && field.enumValues.length > 0) {
          itemSchema.enum = [...field.enumValues];
        }
        return { type: 'array', ...baseMeta, items: itemSchema };
      }
      case 'object-list': {
        const nestedProperties = {};
        const nestedRequired = [];
        for (const subField of field.itemFields || []) {
          nestedProperties[subField.key] = this.buildFieldSchema(subField, definitions);
          if (subField.required === true) {
            nestedRequired.push(subField.key);
          }
        }
        const itemSchema = {
          type: 'object',
          title: field.itemTitle || `${title} Entry`,
          properties: nestedProperties,
          additionalProperties: false,
        };
        if (nestedRequired.length > 0) {
          itemSchema.required = nestedRequired;
        }
        return { type: 'array', ...baseMeta, items: itemSchema };
      }
      case 'relation-name':
      case 'string':
      default:
        return { type: 'string', ...baseMeta };
    }
  }
}

export class ItemDocumentAssembler {
  constructor({ bodyConverter = new BodySectionConverter() } = {}) {
    this.bodyConverter = bodyConverter;
  }

  assembleItem({ item, fields, typeName, itemIndex }) {
    const data = {};
    const fieldSources = {};
    const missingRequiredFields = [];
    const losses = [];
    const relations = [];

    for (const field of fields) {
      const slot = item.slotValues?.[field.slotId || field.key];
      const converted = this.convertFieldValue(field, slot);

      if (converted.losses.length > 0) {
        losses.push(...converted.losses.map((loss) => ({ ...loss, fieldKey: field.key })));
      }

      if (converted.value === undefined) {
        if (field.required === true) {
          missingRequiredFields.push(field.key);
        }
        continue;
      }

      data[field.key] = converted.value;
      fieldSources[field.key] = {
        pageSlug: item.sourcePageSlug,
        pageUrl: item.sourcePageUrl,
        domPath: slot?.domPath,
        evidenceId: slot?.evidenceId,
      };

      if (field.kind === 'relation-name') {
        relations.push({
          fieldKey: field.key,
          targetType: field.relationTarget || field.key,
          value: converted.value,
        });
      }
    }

    const title = this.deriveDocumentTitle(data, item, typeName, itemIndex);
    const metadata = {
      schemaName: typeName,
      title,
    };
    if (typeof data.description === 'string' && data.description.trim() !== '') {
      metadata.description = data.description.trim();
    } else if (typeof data.summary === 'string' && data.summary.trim() !== '') {
      metadata.description = data.summary.trim();
    }

    const slug = toSlug(item.slug || title, `${typeName}-${itemIndex}`);
    return {
      slug,
      document: { metadata, data },
      meta: {
        typeName,
        slug,
        sourcePageSlug: item.sourcePageSlug,
        sourcePageUrl: item.sourcePageUrl,
        unitIds: item.unitIds || [],
        fieldSources,
        missingRequiredFields,
        losses,
        relations,
      },
    };
  }

  convertFieldValue(field, slot) {
    if (slot === undefined) {
      return { value: undefined, losses: [] };
    }

    switch (field.kind) {
      case 'image': {
        const src = String(slot.src || slot.value || '').trim();
        if (src === '') {
          return { value: undefined, losses: [] };
        }
        const alt = String(slot.alt || '').trim();
        const imageValue = { src };
        if (alt !== '') {
          imageValue.alt = alt;
        }
        return { value: imageValue, losses: [] };
      }
      case 'file': {
        const src = String(slot.src || slot.value || '').trim();
        if (src === '') {
          return { value: undefined, losses: [] };
        }
        return { value: { src }, losses: [] };
      }
      case 'date': {
        const normalized = normalizeIsoDate(slot.datetime) || normalizeIsoDate(slot.value);
        return { value: normalized, losses: [] };
      }
      case 'url':
      case 'video-link': {
        const rawUrl = String(slot.href || slot.value || '').trim();
        return { value: rawUrl !== '' ? rawUrl : undefined, losses: [] };
      }
      case 'integer': {
        const parsed = Number.parseInt(String(slot.value), 10);
        return { value: Number.isFinite(parsed) ? parsed : undefined, losses: [] };
      }
      case 'number': {
        const parsed = Number.parseFloat(String(slot.value));
        return { value: Number.isFinite(parsed) ? parsed : undefined, losses: [] };
      }
      case 'boolean': {
        const lowered = String(slot.value || '').trim().toLowerCase();
        if (lowered === 'true' || lowered === 'yes') {
          return { value: true, losses: [] };
        }
        if (lowered === 'false' || lowered === 'no') {
          return { value: false, losses: [] };
        }
        return { value: undefined, losses: [] };
      }
      case 'rich-text': {
        const htmlInput = slot.rawHtml || slot.value || '';
        const converted = this.bodyConverter.convert(htmlInput);
        const value = converted.mode === 'rich-text'
          ? converted.value
          : converted.sections.map((section) => section.text || '').join('');
        return { value: value || undefined, losses: converted.losses };
      }
      case 'body-sections': {
        const htmlInput = slot.rawHtml || slot.value || '';
        const converted = this.bodyConverter.convert(htmlInput);
        if (converted.mode === 'sections') {
          return { value: converted.sections, losses: converted.losses };
        }
        if (converted.value) {
          return { value: [{ text: converted.value }], losses: converted.losses };
        }
        return { value: undefined, losses: converted.losses };
      }
      case 'string-list': {
        if (Array.isArray(slot.values)) {
          const cleaned = slot.values.map((entry) => String(entry || '').trim()).filter(Boolean);
          return { value: cleaned.length > 0 ? cleaned : undefined, losses: [] };
        }
        if (Array.isArray(slot.value)) {
          const cleaned = slot.value.map((entry) => String(entry || '').trim()).filter(Boolean);
          return { value: cleaned.length > 0 ? cleaned : undefined, losses: [] };
        }
        if (typeof slot.value === 'string') {
          const cleaned = slot.value
            .split(/[,|\n]/)
            .map((entry) => entry.trim())
            .filter(Boolean);
          return { value: cleaned.length > 0 ? cleaned : undefined, losses: [] };
        }
        return { value: undefined, losses: [] };
      }
      case 'object-list': {
        if (!Array.isArray(slot.value)) {
          return { value: undefined, losses: [] };
        }
        return { value: slot.value, losses: [] };
      }
      default: {
        const text = slot.value !== undefined ? String(slot.value).trim() : '';
        return { value: text !== '' ? text : undefined, losses: [] };
      }
    }
  }

  deriveDocumentTitle(data, item, typeName, itemIndex) {
    if (typeof data.title === 'string' && data.title.trim() !== '') {
      return data.title.trim();
    }
    if (typeof data.name === 'string' && data.name.trim() !== '') {
      return data.name.trim();
    }
    const firstString = Object.values(data).find((value) => typeof value === 'string' && value.trim() !== '');
    if (firstString) {
      return firstString.trim();
    }
    return item.slug || `${typeName}-${itemIndex}`;
  }
}

export class DocumentBuilder {
  constructor({
    nestedListSplitter = new NestedListSplitter(),
    schemaBuilder = new SchemaBuilder(),
    itemAssembler = new ItemDocumentAssembler(),
  } = {}) {
    this.nestedListSplitter = nestedListSplitter;
    this.schemaBuilder = schemaBuilder;
    this.itemAssembler = itemAssembler;
  }

  buildTypeBundle({ candidateId, naming, fields, items }) {
    const { inlineFields, splitDefinitions } = this.nestedListSplitter.partitionFields(fields, items);
    const { primaryType, relations } = this.buildPrimaryType({
      candidateId,
      naming,
      inlineFields,
      items,
    });
    const { splitTypes, splitRelations } = this.buildSplitTypes({
      candidateId,
      naming,
      splitDefinitions,
      items,
    });
    return {
      primaryType,
      splitTypes,
      relations: [...relations, ...splitRelations],
    };
  }

  buildPrimaryType({ candidateId, naming, inlineFields, items }) {
    const schema = this.schemaBuilder.buildDocumentSchema({
      title: naming.title || toTitleCase(naming.singular),
      fields: inlineFields,
    });
    const documents = [];
    const usedSlugs = new Set();
    const relations = [];

    items.forEach((item, index) => {
      const assembled = this.itemAssembler.assembleItem({
        item,
        fields: inlineFields,
        typeName: naming.singular,
        itemIndex: index + 1,
      });
      assembled.slug = this.ensureUniqueSlug(assembled.slug, usedSlugs);
      assembled.meta.slug = assembled.slug;
      documents.push(assembled);
      for (const relation of assembled.meta.relations) {
        relations.push({ ...relation, sourceType: naming.singular, sourceSlug: assembled.slug });
      }
    });

    return {
      primaryType: {
        candidateId,
        typeName: naming.singular,
        pluralName: naming.plural || `${naming.singular}s`,
        title: naming.title || toTitleCase(naming.singular),
        schemaOrgType: naming.schemaOrgType,
        schema,
        documents,
      },
      relations,
    };
  }

  buildSplitTypes({ candidateId, naming, splitDefinitions, items }) {
    const splitTypes = [];
    const splitRelations = [];

    for (const splitField of splitDefinitions) {
      const splitTypeName = splitField.itemTypeSingular || `${naming.singular}-${splitField.key}`;
      const splitPlural = splitField.itemTypePlural || `${splitTypeName}s`;
      const splitTitle = splitField.itemTitle || toTitleCase(splitTypeName);
      const splitFields = [
        ...(splitField.itemFields || []),
        {
          key: naming.singular,
          title: naming.title || toTitleCase(naming.singular),
          kind: 'relation-name',
          relationTarget: naming.singular,
          required: false,
        },
      ];
      const splitSchema = this.schemaBuilder.buildDocumentSchema({
        title: splitTitle,
        fields: splitFields,
      });
      const splitDocuments = this.buildSplitTypeEntries({
        splitField,
        splitFields,
        splitTypeName,
        parentNaming: naming,
        items,
      });

      splitRelations.push({
        sourceType: naming.singular,
        fieldKey: splitField.key,
        targetType: splitTypeName,
        reason: `Nested list exceeded ${this.nestedListSplitter.maxInlineEntries} multi-field entries`,
      });

      splitTypes.push({
        candidateId,
        typeName: splitTypeName,
        pluralName: splitPlural,
        title: splitTitle,
        schema: splitSchema,
        documents: splitDocuments,
      });
    }

    return { splitTypes, splitRelations };
  }

  buildSplitTypeEntries({ splitField, splitFields, splitTypeName, parentNaming, items }) {
    const documents = [];
    const usedSlugs = new Set();

    for (const parentItem of items) {
      const parentSlot = parentItem.slotValues?.[splitField.slotId || splitField.key];
      const parentTitle = parentItem.slotValues?.heading?.value || parentItem.slug || parentNaming.singular;
      const entries = Array.isArray(parentSlot?.value) ? parentSlot.value : [];
      entries.forEach((entry, entryIndex) => {
        const entrySlotValues = {};
        for (const subField of splitField.itemFields || []) {
          if (entry[subField.key] !== undefined) {
            entrySlotValues[subField.key] = {
              value: entry[subField.key],
              domPath: parentSlot?.domPath,
              evidenceId: parentSlot?.evidenceId,
            };
          }
        }
        entrySlotValues[parentNaming.singular] = {
          value: parentTitle,
          domPath: parentSlot?.domPath,
          evidenceId: parentSlot?.evidenceId,
        };
        const assembled = this.itemAssembler.assembleItem({
          item: {
            slug: entry.slug || entry.title || entry.name,
            sourcePageSlug: parentItem.sourcePageSlug,
            sourcePageUrl: parentItem.sourcePageUrl,
            unitIds: parentItem.unitIds || [],
            slotValues: entrySlotValues,
          },
          fields: splitFields,
          typeName: splitTypeName,
          itemIndex: documents.length + entryIndex + 1,
        });
        assembled.slug = this.ensureUniqueSlug(assembled.slug, usedSlugs);
        assembled.meta.slug = assembled.slug;
        documents.push(assembled);
      });
    }

    return documents;
  }

  extractCandidateItems(candidateMeasures, unitById) {
    return (candidateMeasures?.items || []).map((item) => {
      const units = (item.unitIds || [])
        .map((unitId) => unitById.get(unitId))
        .filter((unit) => unit !== undefined);
      const orderedUnits = [...units].sort((left, right) => {
        const leftRank = left.kind === 'page-detail' ? 0 : 1;
        const rightRank = right.kind === 'page-detail' ? 0 : 1;
        return leftRank - rightRank;
      });

      const slotValues = {};
      for (const unit of orderedUnits) {
        for (const slot of unit.slots || []) {
          if (!(slot.slotId in slotValues)) {
            slotValues[slot.slotId] = slot;
          }
        }
      }

      const detailUnit = orderedUnits.find((unit) => unit.kind === 'page-detail');
      const sourceUnit = detailUnit || orderedUnits[0];
      return {
        slug: extractSlugFromDetailUnit(detailUnit),
        sourcePageSlug: sourceUnit?.pageSlug || item.pageSlugs?.[0] || 'unknown',
        sourcePageUrl: sourceUnit?.pageUrl || '',
        unitIds: item.unitIds || [],
        slotValues,
      };
    });
  }

  ensureUniqueSlug(slug, usedSlugs) {
    if (!usedSlugs.has(slug)) {
      usedSlugs.add(slug);
      return slug;
    }
    let suffix = 2;
    while (usedSlugs.has(`${slug}-${suffix}`)) {
      suffix += 1;
    }
    const unique = `${slug}-${suffix}`;
    usedSlugs.add(unique);
    return unique;
  }
}

export class StructuredContentArtifactBuilder {
  constructor({ documentBuilder = new DocumentBuilder() } = {}) {
    this.documentBuilder = documentBuilder;
  }

  async buildForCandidate({ candidateId, decision, proposed, candidateMeasures, unitById, artifactValidator }) {
    if (!proposed.answers?.typeNaming) {
      return undefined;
    }

    const excludedFieldSet = new Set((decision.excludedFields || []).map((entry) => entry.fieldName));
    const activeFields = (proposed.fields || []).filter((field) => !excludedFieldSet.has(field.key));
    const candidateItems = this.documentBuilder.extractCandidateItems(candidateMeasures, unitById);
    const bundle = this.documentBuilder.buildTypeBundle({
      candidateId,
      naming: proposed.answers.typeNaming,
      fields: activeFields,
      items: candidateItems,
    });

    const schemaOutputs = [];
    const documentOutputs = [];
    const manifestSchemas = [];
    const manifestDocuments = [];

    const allTypes = [bundle.primaryType, ...bundle.splitTypes];
    for (const builtType of allTypes) {
      const schemaRelativePath = `schemas/${builtType.typeName}.json`;
      schemaOutputs.push({ relativePath: schemaRelativePath, schema: builtType.schema });
      const schemaCheck = artifactValidator
        ? await artifactValidator.validateSchema(builtType.schema)
        : { valid: false, source: 'unavailable', errors: ['no artifact validator configured'], warnings: [] };
      manifestSchemas.push({
        typeName: builtType.typeName,
        pluralName: builtType.pluralName,
        title: builtType.title,
        path: `stardust/decide/${schemaRelativePath}`,
        valid: schemaCheck.valid,
        validationSource: schemaCheck.source,
        errors: schemaCheck.errors || [],
        warnings: schemaCheck.warnings || [],
      });

      for (const entry of builtType.documents) {
        const documentRelativePath = `content/${builtType.typeName}/${entry.slug}.json`;
        const metadataRelativePath = `content/${builtType.typeName}/${entry.slug}.meta.json`;
        documentOutputs.push({
          documentRelativePath,
          metadataRelativePath,
          document: entry.document,
          meta: entry.meta,
        });
        const dataCheck = artifactValidator
          ? await artifactValidator.validateData(builtType.schema, entry.document)
          : { valid: false, source: 'unavailable', errors: ['no artifact validator configured'], warnings: [] };
        manifestDocuments.push({
          typeName: builtType.typeName,
          pluralName: builtType.pluralName,
          slug: entry.slug,
          path: `stardust/decide/${documentRelativePath}`,
          metaPath: `stardust/decide/${metadataRelativePath}`,
          valid: schemaCheck.valid && dataCheck.valid,
          validationSource: dataCheck.source,
          errors: dataCheck.errors || [],
          warnings: dataCheck.warnings || [],
          missingRequiredFields: entry.meta.missingRequiredFields,
          losses: entry.meta.losses,
        });
      }
    }

    return {
      relations: bundle.relations,
      schemaOutputs,
      documentOutputs,
      manifestSchemas,
      manifestDocuments,
    };
  }
}

export function buildTypeBundle(input) {
  return new DocumentBuilder().buildTypeBundle(input);
}
