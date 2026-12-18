import { LayoutElement, PageLayoutType } from '../../types';

export type WeeklyDaySequence = {
  pageDays: number[];
  leftDays: number[];
  rightDays: number[];
  fullWeek: number[];
};

const genId = (prefix = '') =>
  `${prefix}${Math.random().toString(36).substring(2, 11)}`;

export const getWeeklyPageDaySequence = (
  layoutType: PageLayoutType | string,
  viewModeOrTemplate?: string,
  startOfWeekDay: number = 1
): WeeklyDaySequence => {
  const normalizedStart = ((startOfWeekDay % 7) + 7) % 7;
  const fullWeek = Array.from({ length: 7 }, (_, i) => (normalizedStart + i) % 7);

  if (layoutType === 'weekly_vertical' || layoutType === 'weekly_horizontal') {
    const leftCount = normalizedStart === 0 ? 4 : 3;
    const leftDays = fullWeek.slice(0, leftCount);
    const rightDays = fullWeek.slice(leftCount);
    const isRight =
      viewModeOrTemplate === 'weekly_right' ||
      viewModeOrTemplate === 'weekly_verso_right';

    return {
      pageDays: isRight ? rightDays : leftDays,
      leftDays,
      rightDays,
      fullWeek,
    };
  }

  return {
    pageDays: fullWeek,
    leftDays: fullWeek,
    rightDays: fullWeek,
    fullWeek,
  };
};

export const cloneElementsDeep = (
  elements: LayoutElement[],
  idPrefix: string = ''
): LayoutElement[] => {
  const groupMapping = new Map<string, string>();
  return elements.map((el) => {
    const cloned: LayoutElement = JSON.parse(JSON.stringify(el));
    cloned.id = genId(idPrefix);
    if (el.groupId) {
      if (!groupMapping.has(el.groupId)) {
        groupMapping.set(el.groupId, genId(idPrefix ? `${idPrefix}grp_` : 'grp_'));
      }
      cloned.groupId = groupMapping.get(el.groupId);
    }
    return cloned;
  });
};

export const getEffectivePlaceholderType = (el: LayoutElement): string => {
  if (el.type === 'date_placeholder') {
    return el.style?.variant || 'day_number';
  }
  return el.type;
};

const PRIMARY_DAY_ANCHOR_TYPES = new Set([
  'planner_day_box',
  'day_number',
  'day_name',
  'holiday',
  'moon',
]);

const MONTH_TYPES = new Set(['month_name', 'month_number']);
const YEAR_TYPES = new Set(['year']);

const ALL_DAY_SEQUENCE_TYPES = new Set([
  'planner_day_box',
  'day_number',
  'day_name',
  'holiday',
  'moon',
  'month_name',
  'month_number',
  'year',
  'date_placeholder',
]);

export const getElementExplicitDayIndex = (el: LayoutElement): number | undefined => {
  if (el.type === 'planner_day_box') {
    return el.style?.plannerDayBox?.dayIndex ?? el.style?.dayIndex;
  }
  return el.style?.dayIndex;
};

export const applyDayIndexToElement = (el: LayoutElement, dayIndex: number): LayoutElement => {
  if (!el.style) {
    el.style = {};
  }
  el.style.dayIndex = dayIndex;
  if (el.type === 'planner_day_box') {
    el.style.plannerDayBox = {
      contentStyle: el.style.plannerDayBox?.contentStyle || 'lines',
      ...(el.style.plannerDayBox || {}),
      dayIndex,
    };
  }
  return el;
};

/**
 * Computes effective day indices for an element list without needing React component state,
 * matching the canvas auto-sequencing rules so duplicate/copy operations stay in sync with what the user sees.
 */
export const computeEffectiveDayIndices = (
  elements: LayoutElement[],
  options: {
    layoutType: PageLayoutType | string;
    viewMode?: string;
    startOfWeekDay?: number;
    isWeeklyContext?: boolean;
  }
): Record<string, number> => {
  const dateElements = elements.filter((el) =>
    ALL_DAY_SEQUENCE_TYPES.has(el.type) || el.type === 'permanent_day_header'
  );
  if (dateElements.length === 0) return {};

  const isWeekly =
    options.isWeeklyContext !== undefined
      ? options.isWeeklyContext
      : String(options.layoutType || '').startsWith('weekly');

  if (isWeekly) {
    const { pageDays } = getWeeklyPageDaySequence(
      options.layoutType,
      options.viewMode,
      options.startOfWeekDay ?? 1
    );

    const explicitIndices = dateElements.map(getElementExplicitDayIndex);
    const definedExplicit = explicitIndices.filter(
      (idx): idx is number => idx !== undefined
    );

    // Check if there are multiple elements of the same primary day type sharing the same explicit dayIndex
    const primarySeenByDay = new Set<string>();
    let hasSameTypeCollision = false;
    for (const el of dateElements) {
      const pType = getEffectivePlaceholderType(el);
      if (!PRIMARY_DAY_ANCHOR_TYPES.has(pType)) continue;
      const idx = getElementExplicitDayIndex(el);
      if (idx !== undefined) {
        const key = `${pType}:${idx}`;
        if (primarySeenByDay.has(key)) {
          hasSameTypeCollision = true;
          break;
        }
        primarySeenByDay.add(key);
      }
    }

    const hasDistinctIndices = new Set(definedExplicit).size > 1;
    const allExplicit =
      dateElements.length > 0 && definedExplicit.length === dateElements.length;

    if (allExplicit && !hasSameTypeCollision && (hasDistinctIndices || dateElements.length === 1)) {
      const mapping: Record<string, number> = {};
      elements.forEach((el) => {
        const d = getElementExplicitDayIndex(el);
        mapping[el.id] = d ?? pageDays[0];
      });
      return mapping;
    }

    const sorted = [...dateElements].sort((a, b) => {
      if (
        options.layoutType === 'weekly_vertical' ||
        options.layoutType === 'weekly_one_page_vertical'
      ) {
        if (Math.abs(a.x - b.x) < 8) return a.y - b.y;
        return a.x - b.x;
      }
      if (Math.abs(a.y - b.y) < 6) return a.x - b.x;
      return a.y - b.y;
    });

    const mapping: Record<string, number> = {};
    let daySeqCursor = 0;
    const seenTypesInDay = new Set<string>();

    sorted.forEach((el) => {
      const explicit = getElementExplicitDayIndex(el);
      if (explicit !== undefined && hasDistinctIndices && !hasSameTypeCollision) {
        mapping[el.id] = explicit;
        return;
      }

      const typeKey = getEffectivePlaceholderType(el);
      if (seenTypesInDay.has(typeKey)) {
        daySeqCursor = (daySeqCursor + 1) % pageDays.length;
        seenTypesInDay.clear();
      }

      mapping[el.id] = pageDays[daySeqCursor] ?? pageDays[0];
      seenTypesInDay.add(typeKey);
    });

    return mapping;
  }

  // Non-weekly layout
  const dayNumbers = dateElements.filter((el) => {
    const t = getEffectivePlaceholderType(el);
    return t === 'day_number' || t === 'planner_day_box';
  });
  const dayNumberIndices = dayNumbers.map(
    (el) => getElementExplicitDayIndex(el) ?? 0
  );
  const hasDuplicateDayNumbers =
    dayNumbers.length > 1 && new Set(dayNumberIndices).size < dayNumbers.length;
  const hasExplicitIndices = dateElements.some((el) => {
    const idx = getElementExplicitDayIndex(el);
    return idx !== undefined && idx !== 0;
  });

  if (hasExplicitIndices && !hasDuplicateDayNumbers) {
    const mapping: Record<string, number> = {};
    elements.forEach((el) => {
      mapping[el.id] = getElementExplicitDayIndex(el) ?? 0;
    });
    return mapping;
  }

  const sorted = [...dateElements].sort((a, b) => {
    if (Math.abs(a.y - b.y) < 3) return a.x - b.x;
    return a.y - b.y;
  });

  const sortedDayNumbers = sorted.filter((el) => {
    const t = getEffectivePlaceholderType(el);
    return t === 'day_number' || t === 'planner_day_box';
  });

  const mapping: Record<string, number> = {};

  if (sortedDayNumbers.length > 1) {
    sortedDayNumbers.forEach((dEl, idx) => {
      mapping[dEl.id] = idx;
    });

    sorted.forEach((el) => {
      if (mapping[el.id] !== undefined) return;
      let closestIdx = 0;
      let minDistance = Infinity;
      sortedDayNumbers.forEach((dEl, idx) => {
        const dist = Math.abs(el.y - dEl.y);
        if (dist < minDistance) {
          minDistance = dist;
          closestIdx = idx;
        }
      });
      mapping[el.id] = closestIdx;
    });

    return mapping;
  }

  // Single day or no day_number elements: keep explicit month/year offset elements anchored to day 0
  let currentIdx = 0;
  const seenTypes = new Set<string>();

  sorted.forEach((el) => {
    const typeKey = getEffectivePlaceholderType(el);
    const isStandaloneMonthOrYear =
      (MONTH_TYPES.has(typeKey) || YEAR_TYPES.has(typeKey)) &&
      (el.style?.monthOffset !== undefined ||
        el.style?.yearOffset !== undefined ||
        dayNumbers.length <= 1);

    if (isStandaloneMonthOrYear) {
      mapping[el.id] = getElementExplicitDayIndex(el) ?? 0;
      return;
    }

    if (seenTypes.has(typeKey)) {
      currentIdx++;
      seenTypes.clear();
    }
    mapping[el.id] = currentIdx;
    seenTypes.add(typeKey);
  });

  return mapping;
};

/**
 * Copies elements between Left <-> Right weekly pages while mapping day/date elements
 * sequentially to the target page's day sequence (e.g., Mon-Wed <-> Thu-Sun).
 */
export const copyWeeklyPageElements = (
  sourceElements: LayoutElement[],
  options: {
    direction: 'left_to_right' | 'right_to_left';
    layoutType: PageLayoutType | string;
    startOfWeekDay?: number;
    idPrefix?: string;
  }
): LayoutElement[] => {
  const { leftDays, rightDays, fullWeek } = getWeeklyPageDaySequence(
    options.layoutType,
    'weekly_left',
    options.startOfWeekDay ?? 1
  );

  const sourceDays =
    options.direction === 'left_to_right' ? leftDays : rightDays;
  const targetDays =
    options.direction === 'left_to_right' ? rightDays : leftDays;

  const sourceView =
    options.direction === 'left_to_right' ? 'weekly_left' : 'weekly_right';
  const effectiveSourceMap = computeEffectiveDayIndices(sourceElements, {
    layoutType: options.layoutType,
    viewMode: sourceView,
    startOfWeekDay: options.startOfWeekDay ?? 1,
    isWeeklyContext: true,
  });

  // Target cycle begins with targetDays[0] and continues sequentially through the week
  // so copying 4 days from Right -> Left maps to Mon, Tue, Wed, Thu instead of colliding.
  const targetStartIdx = Math.max(0, fullWeek.indexOf(targetDays[0]));
  const targetCycle = [
    ...fullWeek.slice(targetStartIdx),
    ...fullWeek.slice(0, targetStartIdx),
  ];

  // Build stable sourceDay -> targetDay mapping preserving sequential slot alignment
  const daySlotMapping = new Map<number, number>();
  sourceDays.forEach((srcDay, slotIdx) => {
    daySlotMapping.set(srcDay, targetCycle[slotIdx % targetCycle.length]);
  });

  // Collect any extra explicit days present on sourceElements that weren't in sourceDays
  const extraSourceDays: number[] = [];
  sourceElements.forEach((el) => {
    if (!ALL_DAY_SEQUENCE_TYPES.has(el.type)) return;
    const srcDay = getElementExplicitDayIndex(el) ?? effectiveSourceMap[el.id];
    if (
      srcDay !== undefined &&
      !daySlotMapping.has(srcDay) &&
      !extraSourceDays.includes(srcDay)
    ) {
      extraSourceDays.push(srcDay);
    }
  });

  const usedTargetDays = new Set<number>(Array.from(daySlotMapping.values()));
  extraSourceDays.forEach((extraSrc) => {
    const nextTarget =
      targetCycle.find((d) => !usedTargetDays.has(d)) ??
      targetCycle[(sourceDays.length + extraSourceDays.indexOf(extraSrc)) % targetCycle.length];
    daySlotMapping.set(extraSrc, nextTarget);
    usedTargetDays.add(nextTarget);
  });

  const clonedList = cloneElementsDeep(sourceElements, options.idPrefix || '');

  return clonedList.map((cloned, idx) => {
    const original = sourceElements[idx];
    if (!ALL_DAY_SEQUENCE_TYPES.has(cloned.type)) {
      return cloned;
    }

    const srcDay =
      getElementExplicitDayIndex(original) ?? effectiveSourceMap[original.id];
    if (srcDay !== undefined && daySlotMapping.has(srcDay)) {
      applyDayIndexToElement(cloned, daySlotMapping.get(srcDay)!);
    } else if (targetDays.length > 0) {
      applyDayIndexToElement(cloned, targetDays[0]);
    }
    return cloned;
  });
};

/**
 * Deep-clones and sequences elements for Duplicate (Ctrl+D / context menu) and Paste (Ctrl+V)
 * across all project models (1_per_page, 2_per_page, weekend_shared, weekly 1p/2p, notebook,
 * devotional, permanent, intro/monthly/divider/filler pages).
 */
export const sequenceClonedElements = (
  sourceElements: LayoutElement[],
  existingTargetElements: LayoutElement[],
  options: {
    layoutType: PageLayoutType | string;
    editMode: string;
    viewMode: string;
    startOfWeekDay?: number;
    mode: 'duplicate' | 'paste';
    idPrefix?: string;
    nameSuffix?: string;
  }
): LayoutElement[] => {
  if (sourceElements.length === 0) return [];

  const isWeeklyContext =
    options.editMode === 'daily' &&
    String(options.layoutType || '').startsWith('weekly');

  const { pageDays, fullWeek } = getWeeklyPageDaySequence(
    options.layoutType,
    options.viewMode,
    options.startOfWeekDay ?? 1
  );

  const existingEffectiveDays = computeEffectiveDayIndices(
    existingTargetElements,
    {
      layoutType: options.layoutType,
      viewMode: options.viewMode,
      startOfWeekDay: options.startOfWeekDay ?? 1,
      isWeeklyContext,
    }
  );

  const sourceEffectiveDays = computeEffectiveDayIndices(sourceElements, {
    layoutType: options.layoutType,
    viewMode: options.viewMode,
    startOfWeekDay: options.startOfWeekDay ?? 1,
    isWeeklyContext,
  });

  // Track occupied day indices per effective type across existing target elements + batch additions
  const usedDaysByType = new Map<string, Set<number>>();
  const markUsedDay = (typeKey: string, dayIdx: number) => {
    if (!usedDaysByType.has(typeKey)) usedDaysByType.set(typeKey, new Set());
    usedDaysByType.get(typeKey)!.add(dayIdx);
  };

  // Track occupied monthOffset per month type, yearOffset for year/full_calendar, and mini_calendar keys
  const usedMonthOffsetsByType = new Map<string, Set<number>>();
  const markUsedMonthOffset = (typeKey: string, offset: number) => {
    if (!usedMonthOffsetsByType.has(typeKey)) {
      usedMonthOffsetsByType.set(typeKey, new Set());
    }
    usedMonthOffsetsByType.get(typeKey)!.add(offset);
  };

  const usedYearOffsets = new Set<number>();
  const usedFullCalYearOffsets = new Set<number>();
  const usedMiniCalRelativeOffsets = new Set<number>();
  const usedMiniCalFixedKeys = new Set<string>();

  existingTargetElements.forEach((el) => {
    const typeKey = getEffectivePlaceholderType(el);
    if (ALL_DAY_SEQUENCE_TYPES.has(el.type)) {
      const effDay =
        getElementExplicitDayIndex(el) ?? existingEffectiveDays[el.id];
      if (effDay !== undefined) {
        markUsedDay(typeKey, effDay);
      }
    }
    if (MONTH_TYPES.has(typeKey)) {
      markUsedMonthOffset(typeKey, el.style?.monthOffset ?? 0);
    }
    if (YEAR_TYPES.has(typeKey)) {
      usedYearOffsets.add(el.style?.yearOffset ?? 0);
    }
    if (el.type === 'full_calendar') {
      usedFullCalYearOffsets.add(el.style?.yearOffset ?? 0);
    }
    if (el.type === 'mini_calendar') {
      const calMode = el.style?.calendarMonthMode || 'sequence';
      if (calMode === 'fixed') {
        const yOff = el.style?.yearOffset ?? 0;
        const fMonth = el.style?.calendarFixedMonth ?? 0;
        usedMiniCalFixedKeys.add(`${yOff}:${fMonth}`);
      } else if (calMode === 'relative') {
        usedMiniCalRelativeOffsets.add(el.style?.calendarOffset ?? 0);
      }
    }
  });

  // Determine batch composition
  const hasPrimaryDayAnchorInBatch = sourceElements.some((el) =>
    PRIMARY_DAY_ANCHOR_TYPES.has(getEffectivePlaceholderType(el))
  );
  const hasMonthInBatch = sourceElements.some((el) =>
    MONTH_TYPES.has(getEffectivePlaceholderType(el))
  );

  // 1. Pre-compute target dayIndex per distinct source day slot so elements sharing a day
  //    (e.g., planner_day_box + day_number + day_name) stay synchronized to the same next day.
  const daySlotTypes = new Map<number, Set<string>>();
  const sourceDaySlotsInOrder: number[] = [];

  sourceElements.forEach((el) => {
    const typeKey = getEffectivePlaceholderType(el);
    const participatesInDaySeq =
      PRIMARY_DAY_ANCHOR_TYPES.has(typeKey) ||
      (hasPrimaryDayAnchorInBatch && (MONTH_TYPES.has(typeKey) || YEAR_TYPES.has(typeKey)));

    if (!participatesInDaySeq) return;

    const srcDay =
      getElementExplicitDayIndex(el) ??
      existingEffectiveDays[el.id] ??
      sourceEffectiveDays[el.id] ??
      (isWeeklyContext ? pageDays[0] : 0);

    if (!daySlotTypes.has(srcDay)) {
      daySlotTypes.set(srcDay, new Set());
      sourceDaySlotsInOrder.push(srcDay);
    }
    daySlotTypes.get(srcDay)!.add(typeKey);
  });

  const resolvedBatchDayMapping = new Map<number, number>();
  sourceDaySlotsInOrder.forEach((srcDay) => {
    const typesInSlot = Array.from(daySlotTypes.get(srcDay) || []);
    const isFreeForSlot = (candidateDay: number) =>
      typesInSlot.every(
        (tKey) => !(usedDaysByType.get(tKey)?.has(candidateDay) ?? false)
      );

    let chosenDay: number;
    if (isWeeklyContext) {
      let candidates: number[];
      if (pageDays.includes(srcDay)) {
        const idxInFull = fullWeek.indexOf(srcDay);
        candidates = [
          ...fullWeek.slice(idxInFull + 1),
          ...fullWeek.slice(0, idxInFull),
        ];
      } else {
        // Cross-page paste (e.g. Left -> Right) or unaligned day: start from target page's days
        candidates = [
          ...pageDays,
          ...fullWeek.filter((d) => !pageDays.includes(d)),
        ];
      }

      const available = candidates.find(isFreeForSlot);
      if (available !== undefined) {
        chosenDay = available;
      } else {
        const fallbackIdx = Math.max(0, fullWeek.indexOf(srcDay));
        chosenDay = fullWeek[(fallbackIdx + 1) % fullWeek.length];
      }
    } else {
      let candidate = srcDay + 1;
      let guard = 0;
      while (!isFreeForSlot(candidate) && guard < 1000) {
        candidate++;
        guard++;
      }
      chosenDay = candidate;
    }

    resolvedBatchDayMapping.set(srcDay, chosenDay);
    typesInSlot.forEach((tKey) => markUsedDay(tKey, chosenDay));
  });

  // 2. Pre-compute monthOffset mapping when standalone months (no primary day anchor) are cloned
  const monthOffsetSlotTypes = new Map<number, Set<string>>();
  const monthOffsetsInOrder: number[] = [];

  if (!hasPrimaryDayAnchorInBatch && hasMonthInBatch) {
    sourceElements.forEach((el) => {
      const typeKey = getEffectivePlaceholderType(el);
      if (!MONTH_TYPES.has(typeKey)) return;
      const srcOffset = el.style?.monthOffset ?? 0;
      if (!monthOffsetSlotTypes.has(srcOffset)) {
        monthOffsetSlotTypes.set(srcOffset, new Set());
        monthOffsetsInOrder.push(srcOffset);
      }
      monthOffsetSlotTypes.get(srcOffset)!.add(typeKey);
    });
  }

  const resolvedBatchMonthOffsetMapping = new Map<number, number>();
  monthOffsetsInOrder.forEach((srcOffset) => {
    const typesInSlot = Array.from(monthOffsetSlotTypes.get(srcOffset) || []);
    let candidate = srcOffset + 1;
    let guard = 0;
    while (
      typesInSlot.some(
        (tKey) => usedMonthOffsetsByType.get(tKey)?.has(candidate) ?? false
      ) &&
      guard < 500
    ) {
      candidate++;
      guard++;
    }
    resolvedBatchMonthOffsetMapping.set(srcOffset, candidate);
    typesInSlot.forEach((tKey) => markUsedMonthOffset(tKey, candidate));
  });

  // 3. Pre-compute standalone yearOffset mapping (no primary day anchor AND no month in batch)
  const yearOffsetsInOrder: number[] = [];
  if (!hasPrimaryDayAnchorInBatch && !hasMonthInBatch) {
    sourceElements.forEach((el) => {
      if (!YEAR_TYPES.has(getEffectivePlaceholderType(el))) return;
      const srcOffset = el.style?.yearOffset ?? 0;
      if (!yearOffsetsInOrder.includes(srcOffset)) {
        yearOffsetsInOrder.push(srcOffset);
      }
    });
  }
  const resolvedBatchYearOffsetMapping = new Map<number, number>();
  yearOffsetsInOrder.forEach((srcOffset) => {
    let candidate = srcOffset + 1;
    let guard = 0;
    while (usedYearOffsets.has(candidate) && guard < 500) {
      candidate++;
      guard++;
    }
    resolvedBatchYearOffsetMapping.set(srcOffset, candidate);
    usedYearOffsets.add(candidate);
  });

  // 4. Deep-clone elements and apply resolved sequences & positions
  const clonedElements = cloneElementsDeep(
    sourceElements,
    options.idPrefix || ''
  );

  const stagger = options.mode === 'paste' ? 5 : 2;

  return clonedElements.map((cloned, idx) => {
    const original = sourceElements[idx];
    const typeKey = getEffectivePlaceholderType(original);

    const participatesInDaySeq =
      PRIMARY_DAY_ANCHOR_TYPES.has(typeKey) ||
      (hasPrimaryDayAnchorInBatch &&
        (MONTH_TYPES.has(typeKey) || YEAR_TYPES.has(typeKey)));

    if (participatesInDaySeq) {
      const srcDay =
        getElementExplicitDayIndex(original) ??
        existingEffectiveDays[original.id] ??
        sourceEffectiveDays[original.id] ??
        (isWeeklyContext ? pageDays[0] : 0);

      const nextDay = resolvedBatchDayMapping.get(srcDay);
      if (nextDay !== undefined) {
        applyDayIndexToElement(cloned, nextDay);
      }
    } else if (!hasPrimaryDayAnchorInBatch && MONTH_TYPES.has(typeKey)) {
      const srcOffset = original.style?.monthOffset ?? 0;
      const nextOffset = resolvedBatchMonthOffsetMapping.get(srcOffset);
      if (nextOffset !== undefined) {
        cloned.style = {
          ...cloned.style,
          monthOffset: nextOffset,
        };
      }
    } else if (
      !hasPrimaryDayAnchorInBatch &&
      !hasMonthInBatch &&
      YEAR_TYPES.has(typeKey)
    ) {
      const srcOffset = original.style?.yearOffset ?? 0;
      const nextOffset = resolvedBatchYearOffsetMapping.get(srcOffset);
      if (nextOffset !== undefined) {
        cloned.style = {
          ...cloned.style,
          yearOffset: nextOffset,
        };
      }
    } else if (cloned.type === 'full_calendar') {
      let candidate = (original.style?.yearOffset ?? 0) + 1;
      let guard = 0;
      while (usedFullCalYearOffsets.has(candidate) && guard < 200) {
        candidate++;
        guard++;
      }
      usedFullCalYearOffsets.add(candidate);
      cloned.style = {
        ...cloned.style,
        yearOffset: candidate,
      };
    } else if (cloned.type === 'mini_calendar') {
      const calMode = original.style?.calendarMonthMode || 'sequence';
      if (calMode === 'fixed') {
        const srcYearOffset = original.style?.yearOffset ?? 0;
        const srcFixedMonth = original.style?.calendarFixedMonth ?? 0;
        let totalMonths = srcYearOffset * 12 + srcFixedMonth + 1;
        let guard = 0;
        while (guard < 240) {
          const yOff = Math.floor(totalMonths / 12);
          const fMonth = ((totalMonths % 12) + 12) % 12;
          const key = `${yOff}:${fMonth}`;
          if (!usedMiniCalFixedKeys.has(key)) {
            usedMiniCalFixedKeys.add(key);
            cloned.style = {
              ...cloned.style,
              yearOffset: yOff,
              calendarFixedMonth: fMonth,
            };
            break;
          }
          totalMonths++;
          guard++;
        }
      } else if (calMode === 'relative') {
        let candidate = (original.style?.calendarOffset ?? 0) + 1;
        let guard = 0;
        while (usedMiniCalRelativeOffsets.has(candidate) && guard < 240) {
          candidate++;
          guard++;
        }
        usedMiniCalRelativeOffsets.add(candidate);
        cloned.style = {
          ...cloned.style,
          calendarOffset: candidate,
        };
      }
      // In 'sequence' mode, renderTemplate's miniCalendarIndexMap increments automatically by array order.
    }

    const dx = original.w >= 95 ? 0 : stagger;
    const dy = original.h >= 95 ? 0 : stagger;
    cloned.x = Math.min(95, original.x + dx);
    cloned.y = Math.min(95, original.y + dy);
    cloned.zIndex = existingTargetElements.length + idx + 1;

    if (options.nameSuffix) {
      cloned.name = `${original.name || original.type}${options.nameSuffix}`;
    }

    return cloned;
  });
};
