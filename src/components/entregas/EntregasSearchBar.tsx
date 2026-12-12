import { Search, Filter, RotateCcw } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EntregasFilters } from './EntregasFilters';
import { Conduce } from '@/types/conduces';

interface EntregasSearchBarProps {
  searchTerm: string;
  onSearchChange: (term: string) => void;
  onClearSearch: () => void;
  totalResults?: number;
  isFiltered?: boolean;
  selectedCity: string;
  onCityChange: (city: string) => void;
  selectedLab: string;
  onLabChange: (lab: string) => void;
  onClearFilters: () => void;
  allConduces: Conduce[];
}

export const EntregasSearchBar = ({
  searchTerm,
  onSearchChange,
  onClearSearch,
  totalResults,
  isFiltered = false,
  selectedCity,
  onCityChange,
  selectedLab,
  onLabChange,
  onClearFilters,
  allConduces
}: EntregasSearchBarProps) => {
  return <div className="space-y-2.5 sm:space-y-4">
      <div className="flex items-center gap-2 sm:gap-4">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input type="search" placeholder="Buscar por número de conduce, cliente, ciudad, razón social..." className="pl-9 sm:pl-10 h-10 sm:h-12 text-sm sm:text-base bg-background border-2 focus:border-primary" value={searchTerm} onChange={e => onSearchChange(e.target.value)} />
        </div>
        
        {searchTerm && <Button variant="outline" size="sm" onClick={onClearSearch} className="h-10 sm:h-12 px-3 sm:px-4 shrink-0">
            <RotateCcw className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">Limpiar</span>
          </Button>}
      </div>

      {/* Filters */}
      <EntregasFilters 
        selectedCity={selectedCity} 
        onCityChange={onCityChange} 
        selectedLab={selectedLab}
        onLabChange={onLabChange}
        onClearFilters={onClearFilters} 
        allConduces={allConduces} 
      />

      {/* Search Results Info */}
      
    </div>;
};