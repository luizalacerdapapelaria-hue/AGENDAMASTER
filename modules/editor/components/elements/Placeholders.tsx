
import React, { useEffect } from 'react';
import { BaseElementProps } from './types';
import { DayData } from '../../../../types';
import { getMonthName, getDayName } from '../../../../core/backend/calendar';
import { getTextStrokeCss } from '../../../../core/logic/textStroke';
import { ensureFontLoaded, getSafeFontFamily } from '../../../../core/logic/fontDetector';

const applyTextTransform = (text: string | number, transform?: string) => {
    const str = String(text);
    if (!str) return str;
    if (transform === 'uppercase') return str.toUpperCase();
    if (transform === 'lowercase') return str.toLowerCase();
    if (transform === 'capitalize') {
        return str.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ');
    }
    if (transform === 'sentence') {
        return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
    }
    return str;
};

const getAlignmentStyles = (style: any): React.CSSProperties => {
    const styles: React.CSSProperties = {
        display: 'flex',
        flexDirection: 'column',
        whiteSpace: 'nowrap',
    };

    if (style.verticalAlign === 'middle') styles.justifyContent = 'center';
    else if (style.verticalAlign === 'bottom') styles.justifyContent = 'flex-end';
    else styles.justifyContent = 'flex-start';

    if (style.textAlign === 'center') styles.alignItems = 'center';
    else if (style.textAlign === 'right') styles.alignItems = 'flex-end';
    else if (style.textAlign === 'justify') {
        styles.alignItems = 'stretch';
        styles.textAlign = 'justify';
    } else styles.alignItems = 'flex-start';

    return styles;
};

export const PlaceholderElement: React.FC<BaseElementProps> = ({ element, dayData, style, isEditor, pageHeight, pageWidth }) => {
    useEffect(() => {
        if (style?.fontFamily) {
            ensureFontLoaded(style.fontFamily);
        }
    }, [style?.fontFamily]);

    const currentYear = new Date().getFullYear();
    let d: DayData = {
        date: new Date(currentYear, 0, 1),
        dayOfMonth: 1,
        month: 0,
        dayOfWeek: new Date(currentYear, 0, 1).getDay(),
        year: currentYear,
        isPaddingDay: false,
        ...(dayData || {})
    };
    
    // Simular maior espaço apenas no editor durante o ajuste de layout, nunca na visualização ou impressão
    if (isEditor && style?.simulateMaxSpace) {
        d.dayOfMonth = 30;
        d.dayOfWeek = 1; // Segunda-feira (Monday)
        d.month = 10; // Novembro (November)
    }
    
    const validVariants = ['day_number', 'day_name', 'month_name', 'month_number', 'year'];
    let effectiveType: string = element.type;
    if (element.type === 'date_placeholder') {
        effectiveType = (style?.variant && validVariants.includes(style.variant)) ? style.variant : 'day_number';
    } else if (!validVariants.includes(effectiveType)) {
        effectiveType = 'day_number';
    }

    const isPaddingBlank = Boolean(d.isPaddingDay && (!d.dayOfMonth || d.dayOfMonth === 0));

    // No editor, elementos sem dia definido recebem fallback apenas se NÃO forem dias intencionalmente vazios (padding)
    if (isEditor && (!d.dayOfMonth || d.dayOfMonth === 0) && !d.isPaddingDay) {
        const fallbackDay = (element.style?.dayIndex !== undefined && element.style.dayIndex >= 0 && element.style.dayIndex <= 6)
            ? (element.style.dayIndex === 0 ? 7 : element.style.dayIndex)
            : ((d.dayOfWeek !== undefined && d.dayOfWeek >= 0 && d.dayOfWeek <= 6)
                ? (d.dayOfWeek === 0 ? 7 : d.dayOfWeek)
                : ((d as any).date ? (d as any).date.getDate() : 1));
        d.dayOfMonth = fallbackDay;
    }

    if (isPaddingBlank) {
        if (effectiveType === 'day_number' || (effectiveType === 'date_placeholder' && (!style?.variant || style?.variant === 'day_number'))) {
            return isEditor ? <div style={{ width: '100%', height: '100%' }} /> : null;
        }
    }

    if (!isEditor && d.dayOfMonth === 0) {
        if (effectiveType === 'day_number' || (effectiveType === 'date_placeholder' && (!style?.variant || style?.variant === 'day_number'))) {
            return null;
        }
        if (d.month === -1 && d.year === 0 && d.dayOfWeek === undefined) {
            return null;
        }
    }

    const alignmentStyles = getAlignmentStyles(style);
    const textTransform = style.textTransform;
    const isSentenceOrCapitalize = textTransform === 'sentence' || textTransform === 'capitalize';
    const cssTransform = isSentenceOrCapitalize ? 'none' : textTransform;

    const renderContent = (content: string | number) => {
        const transformedContent = isSentenceOrCapitalize ? applyTextTransform(content, textTransform) : content;
        const strokeCss = getTextStrokeCss(style, style?.color || '#111827');
        const hasStroke = Boolean(style?.textStrokeWidth && style.textStrokeWidth > 0);
        return (
            <div 
                style={{
                    color: '#111827',
                    ...style, 
                    fontFamily: getSafeFontFamily(style?.fontFamily),
                    ...alignmentStyles, 
                    display: 'flex', 
                    width: '100%', 
                    height: '100%', 
                    whiteSpace: 'nowrap',
                    overflow: 'visible',
                    textOverflow: 'clip',
                    textTransform: cssTransform as any,
                    opacity: d.isPaddingDay ? 0.45 : (style?.opacity ?? 1),
                    ...strokeCss
                }}
            >
                {transformedContent}
            </div>
        );
    };

    const baseMonth = d.month >= 0 ? d.month : 0;
    const rawMonth = baseMonth + (style?.monthOffset || 0);
    const extraYearsFromMonth = Math.floor(rawMonth / 12);
    const effectiveMonth = ((rawMonth % 12) + 12) % 12;
    const effectiveYear = (d.year || currentYear) + (style?.yearOffset || 0) + extraYearsFromMonth;

    switch (effectiveType) {
        case 'day_number': return renderContent(d.dayOfMonth > 0 ? String(d.dayOfMonth).padStart(2, '0') : '');
        case 'month_name': return renderContent(getMonthName(effectiveMonth, style?.nameFormat));
        case 'month_number': return renderContent(String(effectiveMonth + 1).padStart(2, '0'));
        case 'day_name': return renderContent(getDayName(d.dayOfWeek, style?.nameFormat));
        case 'year': return renderContent(effectiveYear);
        case 'date_placeholder': {
            const variant = style?.variant || 'day_number';
            switch (variant) {
                case 'day_number': return renderContent(d.dayOfMonth > 0 ? String(d.dayOfMonth).padStart(2, '0') : '');
                case 'day_name': return renderContent(getDayName(d.dayOfWeek, style?.nameFormat));
                case 'month_name': return renderContent(getMonthName(effectiveMonth, style?.nameFormat));
                case 'month_number': return renderContent(String(effectiveMonth + 1).padStart(2, '0'));
                case 'year': return renderContent(effectiveYear);
                default: return renderContent(d.dayOfMonth > 0 ? String(d.dayOfMonth).padStart(2, '0') : '');
            }
        }
        default: return null;
    }
};
