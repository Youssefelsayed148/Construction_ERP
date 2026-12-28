import { useUrlTab } from '../../hooks/useUrlTab';
import { authService } from '../../services/api';
import { openSection, pageSections } from '../../utils/projectNav';

// The open section of a project page. The row that switches sections is drawn by ProjectShell from the same definition.
export default function useProjectSection(projectId, path) {
  const sections = pageSections(authService.getCurrentUser(), projectId, path);
  const [section] = useUrlTab(sections.map(({ key }) => key), openSection(sections));
  return section;
}
