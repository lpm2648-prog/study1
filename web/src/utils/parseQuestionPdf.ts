import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';

GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export interface QuestionDraft {
  questionText: string;
  options: string[];
  correctOptionIndex: number | null;
  explanation: string;
}

const questionHeading = /^(?:Q(?:uestion)?\s*)?(\d{1,3})[.):]\s*(.+)$/i;
const optionHeading = /(?:^|\s)(?:\(([A-D])\)|([A-D])[).:])\s*/g;

const makeDraft = (content: string): QuestionDraft => {
  const markers = Array.from(content.matchAll(optionHeading));
  if (markers.length < 2) {
    return {
      questionText: content.trim(),
      options: ['', '', '', ''],
      correctOptionIndex: null,
      explanation: '',
    };
  }

  const questionText = content.slice(0, markers[0].index).trim();
  const options = markers.slice(0, 4).map((marker, index) => {
    const start = (marker.index || 0) + marker[0].length;
    const next = markers[index + 1];
    return content.slice(start, next?.index ?? content.length).trim();
  });
  while (options.length < 4) options.push('');

  return {
    questionText,
    options,
    correctOptionIndex: null,
    explanation: '',
  };
};

export const parseQuestionPdf = async (file: File): Promise<QuestionDraft[]> => {
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    throw new Error('Choose a PDF file.');
  }

  const loadingTask = getDocument({ data: await file.arrayBuffer() });
  const document = await loadingTask.promise;
  const lines: string[] = [];

  try {
    if (document.numPages > 100) {
      throw new Error('Question PDFs are limited to 100 pages.');
    }
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const items = (await page.getTextContent()).items
        .filter((item): item is typeof item & { str: string; transform: number[] } =>
          'str' in item && typeof item.str === 'string' && 'transform' in item && Array.isArray(item.transform),
        )
        .map((item) => ({
          text: item.str.trim(),
          x: item.transform[4],
          y: Math.round(item.transform[5]),
        }))
        .filter((item) => item.text);

      const lineGroups = new Map<number, Array<{ text: string; x: number }>>();
      for (const item of items) {
        const line = lineGroups.get(item.y) || [];
        line.push({ text: item.text, x: item.x });
        lineGroups.set(item.y, line);
      }

      for (const [, lineItems] of [...lineGroups.entries()].sort(([left], [right]) => right - left)) {
        const line = lineItems
          .sort((left, right) => left.x - right.x)
          .map((item) => item.text)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (line) lines.push(line);
      }
    }
  } finally {
    await loadingTask.destroy();
  }

  const questionBlocks: string[] = [];
  let currentBlock = '';
  for (const line of lines) {
    const heading = line.match(questionHeading);
    if (heading) {
      if (currentBlock) questionBlocks.push(currentBlock.trim());
      currentBlock = heading[2].trim();
    } else if (currentBlock) {
      currentBlock += ` ${line}`;
    }
  }
  if (currentBlock) questionBlocks.push(currentBlock.trim());

  const drafts = questionBlocks
    .map(makeDraft)
    .filter((draft) => draft.questionText.length > 0);
  if (drafts.length === 0) {
    throw new Error('No numbered questions were found. Use a text-based PDF with questions numbered 1., 2., and so on.');
  }
  return drafts;
};
