/**
 * HTML-Based Inspection Report Generator
 * Optimized for direct printing with perfect layout matching Wasla template
 * Version 6.0 - Security fixes, consistency improvements, and enhanced features
 */

import { COMPANY, LOGO_URL } from '@/lib/brand';

class InspectionReportGenerator {
  constructor() {
    this.config = {
      company: {
        ...COMPANY,
        logo: LOGO_URL,
        placeholderImage: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="400" height="150" viewBox="0 0 400 150"%3E%3Crect fill="%23f3f4f6" width="400" height="150"/%3E%3Ctext x="50%25" y="50%25" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="14" fill="%239ca3af"%3EImage Not Available%3C/text%3E%3C/svg%3E'
      }
    };
    this.page = { size: 'A4', orientation: 'portrait', margin: '0' };
  }

  // Security: Escape HTML to prevent XSS
  escapeHTML(str = "") {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Deterministic report reference — the same inspection always prints the
  // same reference. Derived from the inspection id; falls back to a
  // time-based reference only when no id is available (unsaved data).
  referenceFor(id) {
    const clean = String(id || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (clean) return `WSL-${clean.slice(-6)}`;
    return `WSL-${Date.now().toString().slice(-6)}`;
  }

  // Build the HTML string only — does not open any window. Use this for in-app rendering (iframe).
  async buildHTML(inspectionData, options = {}) {
    if (!inspectionData || typeof inspectionData !== 'object') {
      throw new Error('Invalid inspection data provided');
    }
    this.page = {
      size: options.pageSize || 'A4',
      orientation: options.orientation || 'portrait',
      margin: options.margin || '25mm 20mm 25mm 20mm'
    };
    this.embedMode = options.embedMode === true;
    const reportData = this.processInspectionData(inspectionData);
    return await this.buildCompleteHTML(reportData);
  }

  // Main generation function - writes HTML to window
  async generateReport(inspectionData, options = {}) {
    try {
      // Validate input data
      if (!inspectionData || typeof inspectionData !== 'object') {
        throw new Error('Invalid inspection data provided');
      }

      // Configure page settings
      this.page = {
        size: options.pageSize || 'A4',
        orientation: options.orientation || 'portrait',
        margin: options.margin || '25mm 20mm 25mm 20mm'
      };

      const reportData = this.processInspectionData(inspectionData);
      const htmlContent = await this.buildCompleteHTML(reportData);

      // Use pre-opened window if provided (for mobile compatibility), otherwise open new
      const reportWindow = options.targetWindow || window.open('', 'wasla_report');

      if (!reportWindow || reportWindow.closed || typeof reportWindow.closed === 'undefined') {
        throw new Error('Pop-up blocked. Please allow pop-ups for this site to view the report. Check your browser settings or the address bar for a blocked pop-up icon.');
      }

      // Attach onload BEFORE writing content to prevent race condition
      const onLoaded = () => {
        if (options.autoPrint) {
          setTimeout(() => {
            reportWindow.print();
          }, 500);
        }
      };

      reportWindow.addEventListener('load', onLoaded, { once: true });

      // Optional: Close window after printing when autoPrint is enabled
      try {
        reportWindow.addEventListener('afterprint', () => {
          if (options.autoPrint && !reportWindow.closed) {
            reportWindow.close();
          }
        }, { once: true });
      } catch {
        // Some browsers don't support afterprint
      }

      reportWindow.document.open();
      reportWindow.document.write(htmlContent);
      reportWindow.document.close();

      // Fallback for DOMContentLoaded
      reportWindow.document.addEventListener('DOMContentLoaded', onLoaded, { once: true });

      return { success: true, html: htmlContent, window: reportWindow };

    } catch (error) {
      console.error('Report generation failed:', error);
      throw error;
    }
  }

  // Process inspection data with validation
  processInspectionData(data) {
    // Enhanced validation
    if (!data || typeof data !== 'object') {
      console.error('Invalid inspection data provided');
      throw new Error('Invalid inspection data');
    }

    let passCount = 0;
    let failCount = 0;
    let naCount = 0;

    const processed = {
      reference: this.referenceFor(data.id),
      // Report date is the inspection date, not the print date.
      date: this.formatDate(data.inspection_date || data.created_date || data.created_at || new Date().toISOString()),
      client: data.client_name || 'Client',
      propertyType: this.formatPropertyType(data.property_type || ''),
      location: data.location || 'Property Location',
      inspector: data.inspector_name || 'Inspector',
      result: 'N/A',
      resultFlag: null,
      counts: { pass: 0, fail: 0, na: 0, total: 0 },
      affectedAreas: [],
      recommendations: [],
      categorySummary: []
    };

    // Aggregate item statuses per category for the executive summary
    const categoryStatuses = {};

    if (data.areas && Array.isArray(data.areas)) {
      data.areas.forEach(area => {
        const affectedItems = [];

        if (area.items && Array.isArray(area.items)) {
          area.items.forEach(item => {
            const status = this.statusFor(item);
            const itemName = item.point || item.category || 'Inspection Point';
            const category = this.categoryFor(itemName);

            if (status === 'Pass') passCount++;
            else if (status === 'Fail') failCount++;
            else naCount++;

            // N/A items aren't a result — leave them out of the category roll-up.
            if (status !== 'N/A') {
              if (!categoryStatuses[category]) categoryStatuses[category] = [];
              categoryStatuses[category].push(status);
            }

            const hasIssue = status === 'Fail';
            const comment = (item.comments || '').trim();
            const hasComments = Boolean(comment) && comment !== 'No additional comments';
            const hasPhotos = item.photos && item.photos.length > 0;

            if (hasIssue || hasComments || hasPhotos) {
              // Keep each item's photos attached to the item itself so the
              // report can render photo evidence directly beneath the finding
              // it documents, instead of pooling every photo at area level.
              const itemPhotos = [];
              if (item.photos && Array.isArray(item.photos)) {
                item.photos.forEach(photo => {
                  if (photo.url) {
                    itemPhotos.push({
                      url: photo.url,
                      itemName,
                      description: photo.description || ''
                    });
                  }
                });
              }

              affectedItems.push({
                name: itemName,
                status,
                location: item.location || '',
                comments: item.comments || '',
                category,
                photos: itemPhotos
              });
            }
          });
        }

        if (affectedItems.length > 0) {
          processed.affectedAreas.push({
            name: area.name || 'Inspection Area',
            items: affectedItems
          });
        }
      });
    }

    processed.counts = {
      pass: passCount,
      fail: failCount,
      na: naCount,
      total: passCount + failCount + naCount
    };

    // Overall result: any failure fails the report; otherwise it passes if
    // anything was actually checked; otherwise nothing was inspected.
    if (failCount > 0) {
      processed.result = 'Fail';
      processed.resultFlag = {
        en: `${failCount} item${failCount === 1 ? '' : 's'} failed inspection — see findings`,
        ar: failCount === 1
          ? 'بند واحد لم يجتز الفحص — يُرجى مراجعة النتائج'
          : `${failCount} بنود لم تجتز الفحص — يُرجى مراجعة النتائج`
      };
    } else if (passCount > 0) {
      processed.result = 'Pass';
    } else {
      processed.result = 'N/A';
    }

    // Build executive summary rows from category aggregates
    const categoryOrder = ['Structure', 'MEP', 'Safety', 'Finishes', 'Exterior', 'General'];
    processed.categorySummary = categoryOrder
      .filter(cat => categoryStatuses[cat] && categoryStatuses[cat].length > 0)
      .map(cat => {
        const statuses = categoryStatuses[cat];
        const fails = statuses.filter(s => s === 'Fail').length;
        return {
          category: cat,
          result: fails > 0 ? 'Fail' : 'Pass',
          failCount: fails,
          itemCount: statuses.length
        };
      });

    if (data.recommendations && Array.isArray(data.recommendations)) {
      processed.recommendations = data.recommendations
        .filter(rec => rec && (typeof rec === 'string' ? rec.trim() : rec.action || rec.issue))
        .map(rec => this.normalizeRecommendation(rec));
    }

    if (processed.recommendations.length === 0 && processed.affectedAreas.length > 0) {
      processed.recommendations = this.generateDefaultRecommendations(processed.affectedAreas);
    }

    return processed;
  }

  // Strict Pass / Fail / N/A for an item. Explicit status wins; a legacy A–E
  // grade (from inspections saved before the switch) maps onto a status; the
  // default is N/A.
  statusFor(item) {
    const explicit = this.normalizeStatus(item && item.status);
    if (explicit) return explicit;
    const grade = item && typeof item.grade === 'string' ? item.grade.trim().toUpperCase() : '';
    if (grade === 'A' || grade === 'B') return 'Pass';
    if (grade === 'C' || grade === 'D' || grade === 'E') return 'Fail';
    return 'N/A';
  }

  normalizeStatus(status) {
    if (typeof status !== 'string') return null;
    const s = status.trim().toLowerCase();
    if (s === 'pass') return 'Pass';
    if (s === 'fail') return 'Fail';
    if (s === 'n/a' || s === 'na') return 'N/A';
    return null;
  }

  // Dominant status for a group: a single Fail fails the group; otherwise Pass
  // if anything passed; otherwise N/A.
  worstStatus(statuses) {
    let hasPass = false;
    for (const s of statuses) {
      if (s === 'Fail') return 'Fail';
      if (s === 'Pass') hasPass = true;
    }
    return hasPass ? 'Pass' : 'N/A';
  }

  statusClass(status) {
    if (status === 'Pass') return 'status-pass';
    if (status === 'Fail') return 'status-fail';
    return 'status-na';
  }

  // Convert string or partial object recommendations into a uniform structured row.
  normalizeRecommendation(rec) {
    if (typeof rec === 'string') {
      const text = rec.trim();
      const colonIdx = text.indexOf(':');
      const issue = colonIdx > -1 ? text.slice(0, colonIdx).trim() : 'General';
      const action = colonIdx > -1 ? text.slice(colonIdx + 1).trim() : text;
      const priority = this.inferPriority(action);
      return {
        issue: issue || 'General',
        priority,
        action: action || text,
        timeline: this.timelineFor(priority),
        cost: '—'
      };
    }
    const priority = rec.priority || this.inferPriority(rec.action || rec.issue || '');
    return {
      issue: rec.issue || 'General',
      priority,
      action: rec.action || this.actionFor({ name: rec.issue }),
      timeline: rec.timeline || this.timelineFor(priority)
    };
  }

  inferPriority(text = '') {
    const t = String(text).toLowerCase();
    if (/safety|leak|electric|gas|fire|hazard|broken|crack|mold|structural|urgent/.test(t)) return 'High';
    if (/replace|repair|fix|address|service/.test(t)) return 'Medium';
    return 'Low';
  }

  timelineFor(priority) {
    if (priority === 'High') return 'Within 30 days';
    if (priority === 'Medium') return 'Within 60 days';
    return 'Within 90 days';
  }

  actionFor(item) {
    const name = String(item?.name || '').trim();
    if (!name) return '';
    const lower = name.toLowerCase();
    const text = /crack|leak|structural|foundation|beam|column/.test(lower)
      ? `Investigate ${name}`
      : `Repair/replace ${lower}`;
    return text.length > 80 ? text.slice(0, 77) + '...' : text;
  }

  // Category bucketing — groups items into business categories for the executive summary
  categoryFor(itemName = '') {
    const n = String(itemName).toLowerCase();
    if (/wall|ceiling|floor|foundation|beam|column|slab|roof structure|crack|structural/.test(n)) return 'Structure';
    if (/water|pipe|plumb|drain|sewer|electric|wiring|outlet|switch|breaker|ac\b|hvac|cool|heat|hot water|tank|ventilation|gas\b|panel/.test(n)) return 'MEP';
    if (/fire|alarm|smoke|exit|emergency|safety|extinguish/.test(n)) return 'Safety';
    if (/paint|tile|marble|wood|finish|cabinet|door|window|joinery/.test(n)) return 'Finishes';
    if (/roof|garden|driveway|garage|exterior|facade|landscape|fence|gate/.test(n)) return 'Exterior';
    return 'General';
  }

  // Build complete HTML with enhanced print optimization
  async buildCompleteHTML(data) {
    const { size, orientation, margin } = this.page;
    
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Property Inspection Report - ${this.escapeHTML(data.client)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Cairo:wght@400;600;700&display=swap" rel="stylesheet">
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        :root {
            --brand-primary: #064e3b;
            --brand-accent: #059669;
            --brand-accent-strong: #047857;
            --brand-grey-50: #f9fafb;
            --brand-grey-100: #f3f4f6;
            --brand-grey-200: #e5e7eb;
            --brand-grey-300: #d1d5db;
            --brand-grey-500: #6b7280;
            --brand-grey-600: #4b5563;
            --brand-grey-700: #374151;
            --brand-grey-900: #111827;
        }

        /* Screen: fit the viewport (phones included) so the preview never
           overflows. Print re-pins this to a fixed 210mm A4 page below, and
           the narrow-screen overrides live near the end of this sheet (after
           the base rules) so they actually win the cascade. */
        html, body {
            width: 100%;
            max-width: 210mm;
            margin-left: auto;
            margin-right: auto;
        }

        body {
            font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            font-size: 9pt;
            line-height: 1.4;
            color: var(--brand-grey-900);
            background: var(--brand-grey-50);
            -webkit-text-size-adjust: 100%;
        }

        .font-cairo {
            font-family: 'Cairo', 'Arabic Typesetting', 'Traditional Arabic', Arial, sans-serif;
            line-height: 1.5;
        }

        .toolbar {
            position: fixed;
            top: 20px;
            right: 20px;
            display: flex;
            gap: 10px;
            z-index: 99999;
            pointer-events: auto;
        }

        .toolbar-btn {
            padding: 12px 24px;
            border-radius: 8px;
            border: none;
            cursor: pointer;
            font-weight: 600;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
            transition: all 0.2s;
            font-size: 14px;
            pointer-events: auto;
        }

        .toolbar-btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 6px 8px rgba(0,0,0,0.15);
        }

        .toolbar-btn:active {
            transform: translateY(0);
        }

        .toolbar-btn:focus {
            outline: 2px solid var(--brand-accent);
            outline-offset: 2px;
        }

        .print-button {
            background: var(--brand-accent);
            color: white;
        }

        .print-button:hover {
            background: var(--brand-accent-strong);
        }

        .back-button {
            background: var(--brand-grey-500);
            color: white;
        }

        .back-button:hover {
            background: var(--brand-grey-600);
        }

        .report-container {
            max-width: 900px;
            margin: 20px auto;
            background: white;
            box-shadow: 0 0 20px rgba(0,0,0,0.1);
            position: relative;
            z-index: 1;
        }

        .page {
            padding: 25mm 20mm 25mm 20mm;
            background: white;
            position: relative;
            box-sizing: border-box;
            margin: 0 auto 20px auto;
            max-width: 900px;
        }

        .page::before {
            content: "";
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            width: 400px;
            height: 400px;
            background-image: url('${this.config.company.logo}');
            background-size: contain;
            background-repeat: no-repeat;
            background-position: center;
            opacity: 0.05;
            z-index: 0;
            pointer-events: none;
        }

        .content {
            position: relative;
            z-index: 1;
        }

        .header-logo {
            text-align: center;
            margin-bottom: 10px;
            padding-bottom: 8px;
            border-bottom: 1px solid var(--brand-grey-200);
        }

        .header-logo img {
            width: 84px;
            height: auto;
            max-width: 100%;
        }

        /* Cover page header — Logo | Title | Report Info */
        .cover-header {
            display: grid;
            grid-template-columns: auto 1fr auto;
            gap: 16px;
            align-items: center;
            padding: 14px 18px;
            background: var(--brand-grey-50);
            border: 1px solid var(--brand-grey-200);
            border-top: 3px solid var(--brand-accent);
            border-radius: 8px;
            margin-bottom: 14px;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .cover-header-logo img {
            width: 78px;
            height: auto;
            display: block;
        }

        .cover-header-title h1 {
            text-align: center;
            font-size: 16pt;
            font-weight: 700;
            color: var(--brand-primary);
            line-height: 1.15;
            letter-spacing: 0.3px;
            margin: 0;
        }

        .cover-header-title .subtitle {
            text-align: center;
            font-size: 8pt;
            color: var(--brand-grey-500);
            margin-top: 4px;
            letter-spacing: 0.5px;
            text-transform: uppercase;
        }

        .cover-header-info {
            min-width: 200px;
            font-size: 7.8pt;
            line-height: 1.5;
            color: var(--brand-grey-700);
            border-left: 2px solid var(--brand-grey-200);
            padding-left: 14px;
        }

        .cover-header-info p {
            margin: 0 0 2px 0;
        }

        .cover-header-info strong {
            color: var(--brand-primary);
            font-weight: 600;
        }

        .report-title {
            text-align: center;
            font-size: 18pt;
            font-weight: 700;
            color: var(--brand-primary);
            margin-bottom: 10px;
            letter-spacing: 0.3px;
        }

        .overview-box {
            background: var(--brand-grey-100);
            border: 1px solid var(--brand-grey-200);
            border-radius: 6px;
            padding: 10px;
            margin-bottom: 8px;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .overview-header {
            text-align: center;
            font-size: 11pt;
            font-weight: 700;
            color: var(--brand-primary);
            margin-bottom: 6px;
            border-bottom: 2px solid var(--brand-accent);
            padding-bottom: 5px;
            letter-spacing: 0.3px;
        }

        .two-column {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 0;
            margin-bottom: 6px;
        }

        .two-column > .column {
            padding: 0 14px;
        }

        .two-column > .column:first-child {
            padding-left: 0;
            border-right: 1px solid var(--brand-grey-200);
        }

        .two-column > .column:last-child {
            padding-right: 0;
        }

        .column {
            font-size: 7.8pt;
            line-height: 1.4;
        }

        .column p {
            margin-bottom: 3px;
        }

        .column strong {
            font-weight: 600;
        }

        .section-title {
            font-size: 10.5pt;
            font-weight: 700;
            color: var(--brand-primary);
            margin: 0 0 12px 0;
            padding: 9px 14px;
            background: var(--brand-grey-100);
            border-left: 4px solid var(--brand-accent);
            border-radius: 4px;
            letter-spacing: 0.3px;
            text-transform: uppercase;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .area-block {
            border: 1px solid var(--brand-grey-200);
            border-top: 3px solid var(--brand-accent);
            border-radius: 6px;
            padding: 0;
            margin-bottom: 22px;
            background: #ffffff;
            page-break-inside: auto;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .area-block + .area-block {
            margin-top: 22px;
        }

        .area-block table {
            margin: 0;
        }

        .area-body {
            padding: 12px 14px 14px 14px;
        }

        .area-body .photo-grid {
            margin-top: 12px;
        }

        .area-header {
            display: grid;
            grid-template-columns: auto 1fr auto;
            align-items: center;
            gap: 12px;
            padding: 10px 14px;
            background: var(--brand-grey-50);
            border-bottom: 1px solid var(--brand-grey-200);
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
            page-break-after: avoid;
        }

        .area-number {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-width: 26px;
            height: 26px;
            padding: 0 6px;
            border-radius: 4px;
            background: var(--brand-primary);
            color: #ffffff;
            font-size: 9pt;
            font-weight: 700;
            letter-spacing: 0.4px;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .area-name {
            font-size: 11pt;
            font-weight: 700;
            color: var(--brand-primary);
            text-transform: uppercase;
            letter-spacing: 0.4px;
            line-height: 1.15;
        }

        .area-meta {
            font-size: 7pt;
            color: var(--brand-grey-500);
            text-transform: uppercase;
            letter-spacing: 0.4px;
            margin-top: 2px;
        }

        .area-summary {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            font-size: 7pt;
            color: var(--brand-grey-600);
            text-transform: uppercase;
            letter-spacing: 0.4px;
            white-space: nowrap;
        }

        .area-block table thead {
            display: table-header-group;
        }

        table {
            width: 100%;
            border-collapse: collapse;
            margin: 10px 0;
        }

        th, td {
            border: 1px solid #d1d5db;
            padding: 6px;
            text-align: left;
            font-size: 8pt;
        }

        th {
            background: #f3f4f6;
            font-weight: 600;
        }

        .status-pass {
            background-color: #dcfce7;
            color: #166534;
            padding: 3px 6px;
            border-radius: 10px;
            font-size: 7pt;
            font-weight: 500;
            display: inline-block;
        }

        .status-fail {
            background-color: #fee2e2;
            color: #991b1b;
            padding: 3px 6px;
            border-radius: 10px;
            font-size: 7pt;
            font-weight: 500;
            display: inline-block;
        }

        .status-na {
            background-color: #f3f4f6;
            color: #374151;
            padding: 3px 6px;
            border-radius: 10px;
            font-size: 7pt;
            font-weight: 500;
            display: inline-block;
        }

        .signature-section {
            margin-top: 14px;
            padding-top: 10px;
            border-top: 2px solid #e5e7eb;
        }

        .signature-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 16px;
            margin-bottom: 10px;
        }

        .signature-row {
            display: flex;
            justify-content: space-between;
            padding: 5px 0;
            border-bottom: 1px solid #d1d5db;
            font-size: 8pt;
        }

        .footer-note {
            text-align: center;
            margin-top: 16px;
            padding: 10px;
            background: #f9fafb;
            border-radius: 6px;
        }

        .findings-page {
            min-height: auto;
        }

        .photo-grid {
            display: grid;
            grid-template-columns: 1fr 1fr 1fr;
            gap: 10px;
            margin-top: 12px;
        }

        .photo-item {
            border: 1px solid var(--brand-grey-300);
            border-radius: 6px;
            overflow: hidden;
            background: white;
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
            page-break-inside: avoid;
            break-inside: avoid;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .photo-frame {
            position: relative;
            width: 100%;
            aspect-ratio: 4 / 3;
            background: var(--brand-grey-100);
            overflow: hidden;
        }

        .photo-frame img {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
        }

        .photo-caption {
            padding: 6px 8px 7px 8px;
            background: var(--brand-grey-50);
            border-top: 1px solid var(--brand-grey-200);
            font-size: 6.8pt;
            color: var(--brand-grey-700);
            line-height: 1.35;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .photo-caption .caption-label {
            display: block;
            color: var(--brand-grey-700);
            font-weight: 600;
            font-size: 6.5pt;
            text-transform: uppercase;
            letter-spacing: 0.4px;
        }

        .photo-caption .caption-text {
            display: block;
            color: var(--brand-grey-600);
            font-weight: 400;
            font-size: 6.8pt;
            line-height: 1.35;
        }

        /* Per-finding block: keeps a finding's comment and its photos together
           as one unit instead of separating comments from a pooled photo grid. */
        .finding-item {
            padding: 10px 0;
            border-bottom: 1px solid var(--brand-grey-200);
            page-break-inside: avoid;
            break-inside: avoid;
        }

        .finding-item:last-child {
            border-bottom: none;
            padding-bottom: 2px;
        }

        .finding-head {
            display: grid;
            grid-template-columns: 1fr auto auto;
            align-items: center;
            gap: 10px;
            margin-bottom: 4px;
        }

        .finding-name {
            font-size: 9pt;
            font-weight: 700;
            color: var(--brand-grey-900);
            line-height: 1.2;
        }

        .finding-loc {
            font-size: 7pt;
            color: var(--brand-grey-500);
            text-transform: uppercase;
            letter-spacing: 0.3px;
            white-space: nowrap;
        }

        .finding-status {
            white-space: nowrap;
        }

        .finding-comment {
            font-size: 8pt;
            color: var(--brand-grey-700);
            line-height: 1.45;
        }

        .finding-photos {
            margin-top: 8px;
        }

        h3 {
            font-size: 8.5pt;
            font-weight: 700;
            margin-bottom: 4px;
        }

        .info-box {
            background: #f0f9ff;
            border: 1px solid #bae6fd;
            padding: 8px 12px;
            border-radius: 6px;
            margin: 8px 0;
        }

        .recommendations-table {
            width: 100%;
            border-collapse: separate;
            border-spacing: 0;
            margin-top: 10px;
            border: 1px solid var(--brand-grey-200);
            border-radius: 6px;
            overflow: hidden;
        }

        .recommendations-table th {
            background: var(--brand-primary);
            color: white;
            font-weight: 600;
            font-size: 7.8pt;
            text-transform: uppercase;
            letter-spacing: 0.3px;
            padding: 8px 10px;
            text-align: left;
            border: none;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .recommendations-table td {
            padding: 8px 10px;
            font-size: 8pt;
            border: none;
            border-bottom: 1px solid var(--brand-grey-200);
            vertical-align: top;
        }

        .recommendations-table tbody tr:nth-child(even) td {
            background: var(--brand-grey-50);
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .recommendations-table tbody tr:last-child td {
            border-bottom: none;
        }

        .priority-badge {
            display: inline-block;
            padding: 2px 8px;
            border-radius: 10px;
            font-size: 7pt;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.4px;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .priority-high {
            background: #fee2e2;
            color: #991b1b;
        }

        .priority-medium {
            background: #fef3c7;
            color: #92400e;
        }

        .priority-low {
            background: #dcfce7;
            color: #166534;
        }

        /* Executive Summary */
        .executive-summary {
            margin-bottom: 14px;
        }

        .summary-table {
            width: 100%;
            border-collapse: separate;
            border-spacing: 0;
            border: 1px solid var(--brand-grey-200);
            border-radius: 6px;
            overflow: hidden;
        }

        .summary-table th {
            background: var(--brand-primary);
            color: white;
            font-weight: 600;
            font-size: 7.8pt;
            text-transform: uppercase;
            letter-spacing: 0.3px;
            padding: 7px 10px;
            text-align: left;
            border: none;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .summary-table td {
            padding: 7px 10px;
            font-size: 8.5pt;
            border: none;
            border-bottom: 1px solid var(--brand-grey-200);
            vertical-align: middle;
        }

        .summary-table tbody tr:nth-child(even) td {
            background: var(--brand-grey-50);
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .summary-table tbody tr:last-child td {
            border-bottom: none;
        }

        /* ---- Narrow screens (phones/tablets) ----
           Placed after all base rules so these overrides win the cascade.
           Screen-only: print keeps the full fixed A4 layout below. Makes the
           on-screen preview fit any device width with no horizontal scroll. */
        @media screen and (max-width: 820px) {
            /* Room for the fixed Back and Print buttons on phones */
            .toolbar ~ .report-container {
                padding-top: 76px;
            }
            .report-container,
            .page {
                max-width: 100%;
            }
            .page {
                padding: 16px 14px;
            }
            /* The faint 400px watermark is centered and bleeds past a phone's
               width; scale it down so it never forces horizontal scroll. */
            .page::before {
                width: min(60vw, 400px);
                height: min(60vw, 400px);
            }
            /* Stack the cover header (logo / title / info) so its fixed
               200px info column can't push the page wider than the phone. */
            .cover-header {
                grid-template-columns: 1fr;
            }
            .cover-header-info {
                min-width: 0;
                border-left: 0;
                padding-left: 0;
                border-top: 1px solid var(--brand-grey-200);
                padding-top: 8px;
            }
            /* Long locations wrap onto their own line. */
            .finding-head {
                grid-template-columns: 1fr auto;
            }
            .finding-loc {
                grid-column: 1 / -1;
                white-space: normal;
            }
            /* Signature blocks stack instead of sitting side by side. */
            .signature-grid {
                grid-template-columns: 1fr;
            }
        }

        @media print {
            html, body {
                width: 210mm;
            }

            body {
                background: white;
                margin: 0;
                padding: 0;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
            }

            .toolbar {
                display: none !important;
            }

            .report-container {
                max-width: 100%;
                margin: 0;
                box-shadow: none;
                width: 100%;
            }

            .page {
                padding: 0;
                page-break-after: always;
                break-after: page;
                box-sizing: border-box;
                width: 100%;
                height: auto;
                margin: 0;
                overflow: visible;
            }

            .page::before {
                display: none !important;
            }

            .page:last-child {
                page-break-after: auto;
                break-after: auto;
            }

            /* Findings flow naturally across pages */
            .findings-page {
                padding: 0;
                page-break-inside: auto;
                break-inside: auto;
                page-break-after: auto;
                break-after: auto;
            }

            @page {
                size: ${size} ${orientation};
                margin: ${margin};
                @bottom-center {
                    content: "Wasla Property Solutions • ${data.reference} • Confidential • Page " counter(page) " of " counter(pages);
                    font-size: 7.5pt;
                    color: #6b7280;
                    font-family: 'Inter', sans-serif;
                    letter-spacing: 0.3px;
                }
            }

            .no-break,
            .header-logo {
                page-break-inside: avoid;
                break-inside: avoid;
                page-break-after: avoid;
                break-after: avoid;
            }

            /* Keep section titles attached to the content that follows */
            .section-title {
                page-break-after: avoid;
                break-after: avoid;
                page-break-inside: avoid;
                break-inside: avoid;
            }

            /* Each inspection section (Majlis, Hall, etc.) stays intact as one block.
               Browser falls back to splitting only if a section is taller than one page. */
            .area-block,
            .section-card,
            .recommendations-block {
                page-break-inside: avoid;
                break-inside: avoid;
                page-break-before: auto;
                break-before: auto;
            }

            /* Allow page breaks BETWEEN sections (default), not inside */
            .area-block + .area-block,
            .area-block + .recommendations-block {
                page-break-before: auto;
                break-before: auto;
            }

            table {
                page-break-inside: auto;
                break-inside: auto;
                width: 100%;
            }

            thead {
                display: table-header-group;
            }

            tbody {
                display: table-row-group;
            }

            tr {
                page-break-inside: avoid;
                break-inside: avoid;
            }

            img {
                max-width: 100%;
                height: auto;
                page-break-inside: avoid;
                break-inside: avoid;
            }

            .photo-grid {
                break-inside: auto;
                page-break-inside: auto;
            }

            .photo-item {
                break-inside: avoid;
                page-break-inside: avoid;
            }

            .status-pass, .status-fail, .status-na,
            .overview-box, .info-box {
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
            }

            th {
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
                background: #f3f4f6 !important;
            }

            /* These headings have white text, so they keep their dark green on paper */
            .summary-table th,
            .recommendations-table th {
                background: var(--brand-primary) !important;
            }

            p, li {
                orphans: 3;
                widows: 3;
            }

            h1, h2, h3 {
                page-break-after: avoid;
                break-after: avoid;
            }
        }

        @media screen {
            .page {
                min-height: 277mm;
            }
            .findings-page {
                min-height: auto;
            }
        }
    </style>
</head>
<body>
    ${this.embedMode ? '' : `<div class="toolbar">
        <button class="toolbar-btn back-button"
                onclick="handleBack()"
                aria-label="Return to application"
                title="Close report and return to app">
            ← Back to App
        </button>
        <button class="toolbar-btn print-button"
                id="printButton"
                onclick="handlePrint()"
                aria-label="Print inspection report"
                title="Print or save this report as PDF">
            🖨️ Print Report
        </button>
    </div>`}

    <div class="report-container">
        ${this.renderOverviewPage(data)}
        ${this.renderScopeAndConfidentialityPage(data)}
        ${this.renderFindingsPages(data)}
    </div>

    <script>
        function handleBack() {
            try {
                if (window.opener && !window.opener.closed) {
                    window.opener.focus();
                }
                window.close();
            } catch (e) {
                // Fallback: if window.close() is blocked, navigate to app
                window.location.href = '/Inspections';
            }
        }

        function handlePrint() {
            try {
                window.print();
            } catch (error) {
                console.error('Print error:', error);
                alert('Unable to print. Please use your browser\\'s print function (Ctrl+P or Cmd+P)');
            }
        }

        document.addEventListener('keydown', function(e) {
            if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
                e.preventDefault();
                handlePrint();
            }
        });
    </script>
</body>
</html>`;
  }

  renderExecutiveSummary(data) {
    if (!data.categorySummary || data.categorySummary.length === 0) return '';
    const rows = data.categorySummary.map(row => `
      <tr>
        <td><strong>${this.escapeHTML(row.category)}</strong> <span style="color: var(--brand-grey-500); font-size: 7.5pt;">(${row.itemCount} ${row.itemCount === 1 ? 'item' : 'items'})</span></td>
        <td><span class="${this.statusClass(row.result)}">${this.escapeHTML(row.result)}</span></td>
        <td>${row.failCount > 0
          ? `<span style="color: var(--brand-grey-700); font-size: 7.5pt;">${row.failCount} failed</span>`
          : `<span style="color: var(--brand-grey-500); font-size: 7.5pt;">No issues</span>`}</td>
      </tr>
    `).join('');

    const counts = data.counts || { total: 0, fail: 0, na: 0 };
    const num = (n) => `<span style="color: var(--brand-accent); font-weight: 700;">${n}</span>`;
    const headlineParts = [];
    if (counts.total > 0) headlineParts.push(`${num(counts.total)} item${counts.total === 1 ? '' : 's'} inspected`);
    if (counts.fail > 0) headlineParts.push(`${num(counts.fail)} failed`);
    if (counts.na > 0) headlineParts.push(`${num(counts.na)} N/A`);
    const headline = headlineParts.length
      ? `<div style="font-size: 9pt; color: var(--brand-grey-700); margin: 0 0 8px 0; letter-spacing: 0.2px;">${headlineParts.join(' • ')}</div>`
      : '';

    const areaNames = [];
    (data.affectedAreas || []).forEach(area => {
      if (area.name && !areaNames.includes(area.name)) areaNames.push(area.name);
    });
    const areasLine = areaNames.length
      ? `<div style="font-size: 8pt; color: var(--brand-grey-500); margin-top: 6px;">Areas inspected: ${this.escapeHTML(areaNames.join(', '))}</div>`
      : '';

    return `
      <div class="executive-summary">
        <h2 class="section-title">Executive Summary</h2>
        ${headline}
        <table class="summary-table">
          <thead>
            <tr>
              <th style="width: 46%;">Category</th>
              <th style="width: 27%;">Result</th>
              <th style="width: 27%;">Findings</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        ${areasLine}
      </div>
    `;
  }

  renderOverviewPage(data) {
    const resultColor = data.result === 'Fail' ? '#dc2626'
      : data.result === 'Pass' ? '#059669'
      : '#6b7280';
    const resultFlagBanner = data.resultFlag ? `
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 8px 14px; margin-bottom: 14px; background: #fef2f2; border: 1px solid #fecaca; border-left: 3px solid #dc2626; border-radius: 8px; color: #991b1b; font-weight: 600; font-size: 8.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
                <span>${this.escapeHTML(data.resultFlag.en)}</span>
                <span class="font-cairo" dir="rtl" style="text-align: right;">${this.escapeHTML(data.resultFlag.ar)}</span>
            </div>` : '';
    const metaRow = (label, value) => {
      const v = value == null ? '' : String(value).trim();
      if (!v || v.toLowerCase() === 'n/a') return '';
      return `<p><strong>${label}:</strong> ${this.escapeHTML(v)}</p>`;
    };
    return `
    <div class="page">
        <div class="content">
            <div class="cover-header">
                <div class="cover-header-logo">
                    <img src="${this.escapeHTML(this.config.company.logo)}" alt="Wasla Logo" onerror="this.style.display='none'">
                </div>
                <div class="cover-header-title">
                    <h1>Property Inspection Report</h1>
                    <div class="subtitle">Wasla Property Solutions</div>
                </div>
                <div class="cover-header-info">
                    ${metaRow('Report Ref', data.reference)}
                    ${metaRow('Date', data.date.en)}
                    ${metaRow('Inspector', data.inspector)}
                    ${metaRow('Property', data.propertyType)}
                    ${metaRow('Location', data.location)}
                    ${data.result ? `<p><strong>Result:</strong> <span style="font-weight: 700; color: ${resultColor};">${this.escapeHTML(data.result)}</span></p>` : ''}
                </div>
            </div>
${resultFlagBanner}
            ${this.renderExecutiveSummary(data)}

            <div class="overview-box">
                <div class="overview-header">
                    OVERVIEW <span class="font-cairo">نظرة عامة</span>
                </div>
                
                <div class="two-column">
                    <div class="column">
                        <p>Dear <strong>${this.escapeHTML(data.client)}</strong></p>
                        <p>Thank you for choosing <strong>${this.escapeHTML(this.config.company.name)}</strong> to carry out the inspection of your property.</p>
                        <p>This report presents the inspection findings and measurements as documented on site on the date of the visit, and the presence of certain observations is common in property inspections.</p>
                        <p>Please review the attached report carefully before making your final decision. If you require any further clarification regarding the condition of the property, please feel free to contact us by phone or email between 9:00 a.m. and 5:00 p.m.</p>
                        <p><strong>Email:</strong> ${this.escapeHTML(this.config.company.email)}</p>
                        <p><strong>Mobile:</strong> ${this.escapeHTML(this.config.company.phone)}</p>
                    </div>
                    
                    <div class="column font-cairo" style="text-align: right;" dir="rtl">
                        <p>الأفاضل/ <strong>${this.escapeHTML(data.client)}</strong> المحترمون</p>
                        <p>نشكر لكم اختياركم <strong>"${this.escapeHTML(this.config.company.nameAr)}"</strong> للقيام بفحص العقار الخاص بكم.</p>
                        <p>يُقدم هذا التقرير نتائج الفحص والقياسات كما تم توثيقها ميدانيًا في تاريخ الزيارة، ووجود بعض الملاحظات يُعد أمر شائع في عمليات الفحص العقاري.</p>
                        <p>يرجى مراجعة التقرير المرفق بعناية قبل اتخاذ قراركم النهائي، و إذا كنتم بحاجة إلى توضيحات إضافية حول حالة العقار، فلا تترددوا بالتواصل معنا عبر الهاتف أو البريد الإلكتروني من الساعة ٩ صباحًا حتى ٥ مساءً على وسائل التواصل التالية:</p>
                        <p><strong>البريد الإلكتروني:</strong> ${this.escapeHTML(this.config.company.email)}</p>
                        <p><strong>الهاتف:</strong> 968+ ٩٠٦٩٩٧٩٩</p>
                    </div>
                </div>
            </div>

            <div class="two-column" style="margin-top: 5px;">
                <div class="column">
                    <h3>No property is perfect.</h3>
                    <p>Every building has imperfections or items that are ready for maintenance. It's the inspector's task to discover and report these so you can make informed decisions. This report should not be used as a tool to demean property, but rather as a way to illuminate the realities of the property.</p>
                </div>
                <div class="column font-cairo" style="text-align: right;" dir="rtl">
                    <h3>لا يوجد عقار مثالي</h3>
                    <p>كل عقار يحتوي على بعض العيوب أو الأجزاء التي تحتاج إلى صيانة. دور المفتش هو تحديد هذه النقاط وتقديمها بوضوح لمساعدتكم في اتخاذ قرارات مستنيرة. هذا التقرير لا يُقصد به التقليل من قيمة العقار، وإنما يهدف إلى توضيح الحالة الواقعية له.</p>
                </div>
            </div>

            <div class="two-column" style="margin-top: 5px;">
                <div class="column">
                    <h3>This report is not an appraisal.</h3>
                    <p>When an appraiser determines worth, only the most obvious conditions of a property are taken into account to establish a safe loan amount. In effect, the appraiser is representing the interests of the lender. Home inspectors focus more on the interests of the prospective buyer; and, although inspectors must be careful not to make any statements relating to property value, their findings can help buyers more completely understand the true costs of ownership.</p>
                </div>
                <div class="column font-cairo" style="text-align: right;" dir="rtl">
                    <h3>هذا التقرير ليس تقييمًا سعريًا</h3>
                    <p>عند قيام المثمن بتحديد قيمة العقار، فإنه يأخذ بعين الاعتبار فقط العيوب الظاهرة لتقدير مبلغ قرض آمن. بمعنى آخر، فإن المثمن يُمثل مصلحة الجهة المُقرضة. أما فاحص العقار، فيركز على مصلحة المشتري المحتمل. ورغم أن المفتش لا يحدد قيمة العقار، إلا أن نتائج الفحص تساعد المشتري في فهم التكاليف الحقيقية لامتلاك العقار.</p>
                </div>
            </div>

            <div class="two-column" style="margin-top: 5px;">
                <div class="column">
                    <h3>Maintenance costs are normal.</h3>
                    <p>Homeowners should plan to spend around 1% of the total value of a property in maintenance costs, annually. (Annual costs of rental property maintenance are often 2%, or more.) If considerably less than this percentage has been invested during several years preceding an inspection, the property will usually show the obvious signs of neglect; and the new property owners may be required to invest significant time and money to address accumulated maintenance needs.</p>
                </div>
                <div class="column font-cairo" style="text-align: right;" dir="rtl">
                    <h3>تكاليف الصيانة أمر طبيعي</h3>
                    <p>ينبغي على مالكي العقارات تخصيص ما يُعادل ١٪ من قيمة العقار سنويًا لأعمال الصيانة الدورية. أما العقارات المؤجرة فقد تصل النسبة إلى ٢٪ أو أكثر. وإذا لم يتم استثمار هذه النسبة على مدى عدة سنوات، فستظهر مؤشرات واضحة على الإهمال، مما يُحتم على المالك الجديد دفع تكاليف كبيرة لاحقًا لمعالجة هذه الإهمالات.</p>
                </div>
            </div>
        </div>
    </div>`;
  }

  renderScopeAndConfidentialityPage(data) {
    return `
    <div class="page">
        <div class="content">
            <div class="header-logo">
                <img src="${this.escapeHTML(this.config.company.logo)}" alt="Wasla Logo" onerror="this.style.display='none'">
            </div>

            <div class="two-column">
                <div class="column">
                    <h3 style="font-size: 10pt; font-weight: 700; color: #4b5563; margin-bottom: 6px;">SCOPE OF THE INSPECTION:</h3>
                    <p>This report details the outcome of a visual survey of the property detailed in the annexed inspection checklist in order to check the quality of workmanship against applicable standards.</p>
                    <p>It covers both the interior and the exterior of the property as well as garden, driveway and garage if relevant. Areas not inspected, for whatever reason, cannot guarantee that these areas are free from defects.</p>
                    <p>This report was formed as per the client request as a supportive opinion to enable him to have better understanding about property conditions. Our opinion does not study the property value or the engineering of the structure rather it studies the functionality of the property. This report will be listing the property defects supported by images and videos, by showing full study of the standards of property status and functionality including other relevant elements of the property as stated in the checklist.</p>
                </div>
                <div class="column font-cairo" style="text-align: right;" dir="rtl">
                    <h3 style="font-size: 10pt; font-weight: 700; color: #4b5563; margin-bottom: 6px;">نطاق الفحص</h3>
                    <p>يوضح هذا التقرير نتيجة الفحص البصري للعقار كما هو مفصل في قائمة الفحص المرفقة، بهدف تقييم جودة التنفيذ مقارنة بالمعايير المعتمدة.</p>
                    <p>يشمل الفحص المناطق الداخلية والخارجية، بالإضافة إلى الحديقة، والممر، والجراج ( إن وُجد). كما لا يمكن ضمان خلو المناطق غير المفحوصة من العيوب لأي سببٍ كان.</p>
                    <p>وقد تم إعداد هذا التقرير بناءً على طلب العميل لتقديم رأي داعم يساعده على فهم حالة العقار بشكل أفضل. رأينا الفني لا يشمل تقييم القيمة السوقية أو التحليل الإنشائي، بل يركز على حالة العقار ووظائفه العامة. كما سيتم سرد العيوب المرصودة بناءً على دراسة كاملة لمعايير الحالة والأداء الوظيفي للعقار مشمولة بالصور والفيديوهات، إلى جانب العناصر الأخرى ذات الصلة كما هو موضح في قائمة الفحص.</p>
                </div>
            </div>

            <div class="two-column" style="margin-top: 5px;">
                <div class="column">
                    <h3 style="font-size: 10pt; font-weight: 700; color: #4b5563; margin-bottom: 6px;">CONFIDENTIALITY OF THE REPORT:</h3>
                    <p>The inspection report is to be prepared for the Client for the purpose of informing of the major deficiencies in the condition of the subject property and is solely and exclusively for Client's own information and may not be relied upon by any other person. Client may distribute copies of the inspection report to the seller and the real estate agents directly involved in this transaction, but Client and Inspector do not in any way intend to benefit said seller or the real estate agents directly or indirectly through this Agreement or the inspection report. In the event that the inspection report has been prepared for the SELLER of the subject property, an authorized representative of ${this.escapeHTML(this.config.company.name)} will return to the property, for a fee, to meet with the BUYER for a consultation to provide a better understanding of the reported conditions and answer.</p>
                </div>
                <div class="column font-cairo" style="text-align: right;" dir="rtl">
                    <h3 style="font-size: 10pt; font-weight: 700; color: #4b5563; margin-bottom: 6px;">سرية التقرير</h3>
                    <p>تم إعداد تقرير الفحص هذا خصيصًا للعميل بغرض إعلامه بالنواقص الجوهرية في حالة العقار محل الفحص، وهو للاستخدام الشخصي فقط ولا يجوز الاعتماد عليه من قبل أي طرف آخر. يجوز للعميل مشاركة نسخة من التقرير مع البائع أو وكلاء العقارات المعنيين بهذه الصفقة، إلا أن كل من العميل والفاحص لا يقصدان من خلال هذا التقرير تحقيق أي منفعة مباشرة أو غير مباشرة لهؤلاء الأطراف. وفي حال تم إعداد هذا التقرير بطلب من البائع، فإن ممثلًا معتمدًا من شركة ${this.escapeHTML(this.config.company.nameAr)} سيعود إلى العقار – مقابل رسوم – لعقد جلسة استشارية مع المشتري بهدف توضيح الملاحظات الواردة في التقرير والإجابة عن استفساراته.</p>
                </div>
            </div>

            <div class="signature-section">
                <div class="signature-grid">
                    <div>
                        <div class="signature-row">
                            <span style="font-weight: 600;">Client Name:</span>
                            <span>${this.escapeHTML(data.client)}</span>
                        </div>
                        <div class="signature-row">
                            <span style="font-weight: 600;">Signature:</span>
                            <span style="color: #9ca3af;">_____________________<br><span style="font-size: 6.5pt; color: #9ca3af;">Sign on print</span></span>
                        </div>
                        <div class="signature-row">
                            <span style="font-weight: 600;">Prepared by:</span>
                            <span>${this.escapeHTML(data.inspector)}</span>
                        </div>
                        <div class="signature-row">
                            <span style="font-weight: 600;">Stamp</span>
                            <span style="color: #9ca3af;">_____________________<br><span style="font-size: 6.5pt; color: #9ca3af;">Stamp on print</span></span>
                        </div>
                        <div class="signature-row">
                            <span style="font-weight: 600;">Date:</span>
                            <span>${this.escapeHTML(data.date.en)}</span>
                        </div>
                    </div>
                    <div class="font-cairo" style="text-align: right;" dir="rtl">
                        <div class="signature-row">
                            <span>${this.escapeHTML(data.client)}</span>
                            <span style="font-weight: 600;">:اسم العميل</span>
                        </div>
                        <div class="signature-row">
                            <span style="color: #9ca3af;">_____________________<br><span style="font-size: 6.5pt; color: #9ca3af;">ُيوقع عند الطباعة</span></span>
                            <span style="font-weight: 600;">:التوقيع</span>
                        </div>
                        <div class="signature-row">
                            <span>${this.escapeHTML(data.inspector)}</span>
                            <span style="font-weight: 600;">:أعد التقرير بواسطة</span>
                        </div>
                        <div class="signature-row">
                            <span style="color: #9ca3af;">_____________________<br><span style="font-size: 6.5pt; color: #9ca3af;">يُختم عند الطباعة</span></span>
                            <span style="font-weight: 600;">الختم</span>
                        </div>
                        <div class="signature-row">
                            <span>${this.escapeHTML(data.date.ar)}</span>
                            <span style="font-weight: 600;">:التاريخ</span>
                        </div>
                    </div>
                </div>

                <div class="footer-note">
                    <p style="font-weight: 600; margin-bottom: 4px; font-size: 8pt;">Property Inspection report is annexed | مرفق تقرير الفحص</p>
                    <p style="font-size: 7pt; color: #6b7280;">${this.escapeHTML(this.config.company.name)} CR. ${this.escapeHTML(this.config.company.registration)} | ${this.escapeHTML(this.config.company.nameAr)} س ت ${this.escapeHTML(this.config.company.registration)}</p>
                </div>
            </div>
        </div>
    </div>`;
  }

  renderFindingsPages(data) {
    let findingsContent = '';

    if (data.affectedAreas && data.affectedAreas.length > 0) {
      data.affectedAreas.forEach((area, areaIndex) => {
        const naItems = (area.items || []).filter(i => i.status === 'N/A').length;
        const inspectedItems = (area.items || []).length - naItems;
        const areaMeta = [
          (inspectedItems > 0 || naItems === 0) && `${inspectedItems} ${inspectedItems === 1 ? 'item' : 'items'} inspected`,
          naItems > 0 && `${naItems} not applicable`,
        ].filter(Boolean).join(' \u2022 ');
        const worst = this.worstStatus((area.items || []).map(i => i.status));
        const summaryChip = `<span class="${this.statusClass(worst)}">${this.escapeHTML(worst)}</span>`;
        const areaNumber = String(areaIndex + 1).padStart(2, '0');

        findingsContent += `
                <div class="area-block section-card">
                <div class="area-header no-break">
                    <span class="area-number">${areaNumber}</span>
                    <div>
                        <div class="area-name">${this.escapeHTML(area.name)}</div>
                        <div class="area-meta">${areaMeta}</div>
                    </div>
                    <span class="area-summary">${summaryChip}</span>
                </div>

                <div class="area-body">`;

        // One self-contained block per finding: name + condition + location,
        // the inspector's comment, then THAT finding's photos directly beneath
        // — so photo evidence stays tied to the comment it documents.
        area.items.forEach(item => {
          const status = item.status || 'N/A';
          const statusBadge = `<span class="${this.statusClass(status)}">${this.escapeHTML(status)}</span>`;

          const locationChip = item.location && item.location.trim()
            ? `<span class="finding-loc">Location: ${this.escapeHTML(item.location)}</span>`
            : '';

          let photosHtml = '';
          if (item.photos && item.photos.length > 0) {
            photosHtml += `<div class="photo-grid finding-photos">`;
            item.photos.forEach(photo => {
              const caption = photo.description && photo.description.trim()
                ? `<span class="caption-text">${this.escapeHTML(photo.description)}</span>`
                : `<span class="caption-label">${this.escapeHTML(photo.itemName || item.name)}</span>`;
              photosHtml += `
                    <div class="photo-item">
                        <div class="photo-frame">
                            <img src="${this.escapeHTML(photo.url)}"
                                 alt="${this.escapeHTML(item.name)}"
                                 onerror="this.src='${this.escapeHTML(this.config.company.placeholderImage)}'">
                        </div>
                        <div class="photo-caption">${caption}</div>
                    </div>`;
            });
            photosHtml += `</div>`;
          }

          findingsContent += `
                <div class="finding-item">
                    <div class="finding-head">
                        <span class="finding-name">${this.escapeHTML(item.name)}</span>
                        ${locationChip}
                        <span class="finding-status">${statusBadge}</span>
                    </div>
                    <div class="finding-comment">${this.escapeHTML(item.comments || 'No additional comments')}</div>
                    ${photosHtml}
                </div>`;
        });

        findingsContent += `</div></div>`;
      });
    }

    // Recommendations section as a structured action-items table
    if (data.recommendations && data.recommendations.length > 0) {
      findingsContent += `
                <div class="recommendations-block" style="margin-top: 22px;">
                <h2 class="section-title no-break">Action Items &amp; Recommendations</h2>
                <table class="recommendations-table">
                    <thead>
                        <tr>
                            <th style="width: 30%;">Issue</th>
                            <th style="width: 14%;">Priority</th>
                            <th style="width: 38%;">Action</th>
                            <th style="width: 18%;">Timeline</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${data.recommendations.map(rec => {
                          const priority = (rec.priority || 'Low');
                          const priorityClass = priority.toLowerCase() === 'high' ? 'priority-high'
                            : priority.toLowerCase() === 'medium' ? 'priority-medium'
                            : 'priority-low';
                          return `
                        <tr>
                            <td>${this.escapeHTML(rec.issue || '')}</td>
                            <td><span class="priority-badge ${priorityClass}">${this.escapeHTML(priority)}</span></td>
                            <td>${this.escapeHTML(rec.action || '')}</td>
                            <td>${this.escapeHTML(rec.timeline || '')}</td>
                        </tr>`;
                        }).join('')}
                    </tbody>
                </table>
                </div>`;
    }

    // Wrap all findings in a single flowing page container
    return `
        <div class="page findings-page">
            <div class="content">
                <div class="header-logo no-break">
                    <img src="${this.escapeHTML(this.config.company.logo)}" alt="Wasla Logo" onerror="this.style.display='none'">
                </div>
                <h1 style="font-size: 14pt; font-weight: 700; text-align: center; margin-bottom: 14px; color: var(--brand-primary); letter-spacing: 0.3px;">Inspection Findings</h1>
                ${findingsContent}
            </div>
        </div>`;
  }

  // Enhanced date formatting with bilingual support
  formatDate(dateString) {
    const date = new Date(dateString);
    return {
      en: date.toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
      }),
      ar: date.toLocaleDateString('ar-SA', { 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
      })
    };
  }

  formatPropertyType(type) {
    const types = {
      'villa': 'Villa',
      'apartment': 'Apartment', 
      'building': 'Building',
      'office': 'Office'
    };
    return types[type] || type || 'Property';
  }

  generateDefaultRecommendations(affectedAreas) {
    const recommendations = [];
    affectedAreas.forEach(area => {
      const failedItems = area.items.filter(item => item.status === 'Fail');
      failedItems.forEach(item => {
        const priority = this.inferPriority(`${item.name} ${item.comments || ''}`);
        recommendations.push({
          issue: `${area.name} — ${item.name}`,
          priority,
          action: this.actionFor(item),
          timeline: this.timelineFor(priority)
        });
      });
    });

    if (recommendations.length === 0) {
      recommendations.push({
        issue: 'Routine maintenance',
        priority: 'Low',
        action: 'Continue regular maintenance schedule',
        timeline: 'Ongoing'
      });
      recommendations.push({
        issue: 'Next inspection',
        priority: 'Low',
        action: 'Schedule next inspection per maintenance calendar',
        timeline: '12 months'
      });
    }

    return recommendations;
  }
}

export async function generateInspectionReport(inspectionData, options = {}) {
  const generator = new InspectionReportGenerator();
  return await generator.generateReport(inspectionData, options);
}

export async function buildInspectionReportHTML(inspectionData, options = {}) {
  const generator = new InspectionReportGenerator();
  return await generator.buildHTML(inspectionData, { ...options, embedMode: true });
}

// Standalone, full-page report document (NOT embedded/sandboxed): includes the
// print toolbar and a top-level window.print() handler. Used for the "Print /
// Save PDF" flow, which opens this in a new tab — printing a top-level document
// works reliably on mobile, unlike iframe.contentWindow.print().
export async function buildPrintableReportHTML(inspectionData, options = {}) {
  const generator = new InspectionReportGenerator();
  return await generator.buildHTML(inspectionData, { ...options, embedMode: false });
}

export { InspectionReportGenerator };