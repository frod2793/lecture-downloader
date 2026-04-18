import { LectureMetadataDTO } from '../models/LectureMetadataDTO';

/**
 * 강의 선택 뷰모델 (Senior Dev Rule: MVVM Architecture)
 */
export class LectureSelectorViewModel {
    private m_lectures: LectureMetadataDTO[] = [];
    private m_selectedIndices: Set<number> = new Set();
    
    // 이벤트를 위한 콜백 (View 바인딩용)
    public onSelectionChanged?: () => void;

    public setLectures(lectures: LectureMetadataDTO[]) {
        this.m_lectures = lectures;
        this.m_selectedIndices.clear();
        if (this.onSelectionChanged) this.onSelectionChanged();
    }

    public toggleSelection(index: number) {
        if (this.m_selectedIndices.has(index)) {
            this.m_selectedIndices.delete(index);
        } else {
            this.m_selectedIndices.add(index);
        }
        if (this.onSelectionChanged) this.onSelectionChanged();
    }

    public selectAll() {
        this.m_selectedIndices = new Set(this.m_lectures.map(l => l.index));
        if (this.onSelectionChanged) this.onSelectionChanged();
    }

    public selectNone() {
        this.m_selectedIndices.clear();
        if (this.onSelectionChanged) this.onSelectionChanged();
    }

    public getSelectedLectures(): LectureMetadataDTO[] {
        return this.m_lectures.filter(l => this.m_selectedIndices.has(l.index));
    }

    public getAllLectures(): LectureMetadataDTO[] {
        return this.m_lectures;
    }

    public getSelectionCount(): number {
        return this.m_selectedIndices.size;
    }

    public isSelected(index: number): boolean {
        return this.m_selectedIndices.has(index);
    }
}
