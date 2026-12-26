import { ChevronLeft, ChevronRight } from "lucide-react";

export function SessionPagination({ page, pageSize, totalItems, onPageChange }: {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
}) {
  const pageCount = Math.ceil(totalItems / pageSize);
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Recording pages" className="pager">
      <span>{(page - 1) * pageSize + 1} to {Math.min(page * pageSize, totalItems)} of {totalItems}</span>
      <button type="button" className="icon-btn" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)}><ChevronLeft size={18} /></button>
      <button type="button" className="icon-btn" aria-label="Next page" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}><ChevronRight size={18} /></button>
    </nav>
  );
}
