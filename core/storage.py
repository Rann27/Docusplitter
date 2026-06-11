import os
import sys
import json
from pathlib import Path
from typing import Dict, Optional


class ConfigStorage:
    """Handles config.json storage with platform-specific paths."""
    
    def __init__(self, app_name: str = 'doc-splitter'):
        self.app_name = app_name
        self.config_path = self._get_config_path()
        self._ensure_config_dir()
        
    def _get_config_path(self) -> Path:
        """Get platform-specific config path."""
        if os.name == 'nt':  # Windows
            config_dir = Path(os.environ.get('APPDATA', '')) / self.app_name
        elif os.name == 'posix':
            home = Path.home()
            if sys.platform == 'darwin':  # macOS
                config_dir = home / 'Library' / 'Application Support' / self.app_name
            else:  # Linux
                config_dir = home / '.config' / self.app_name
        else:
            # Fallback to current directory
            config_dir = Path.cwd() / '.config' / self.app_name
        
        return config_dir / 'config.json'
    
    def _ensure_config_dir(self):
        """Ensure config directory exists."""
        self.config_path.parent.mkdir(parents=True, exist_ok=True)
    
    def get_config(self) -> Dict:
        """Load config from file, return default if not exists."""
        default_config = {
            'theme': 'light',
            'lastOutputPath': '',
            'lastSplitMethod': 'n_parts',
            'lastNParts': 5,
            'lastMarker': '',
            'lastStyle': '',
            'windowWidth': 1200,
            'windowHeight': 800
        }
        
        if not self.config_path.exists():
            return default_config
        
        try:
            with open(self.config_path, 'r', encoding='utf-8') as f:
                config = json.load(f)
            # Merge with defaults to ensure all keys exist
            return {**default_config, **config}
        except (json.JSONDecodeError, IOError):
            return default_config
    
    def save_config(self, config: Dict) -> bool:
        """Save config to file."""
        try:
            with open(self.config_path, 'w', encoding='utf-8') as f:
                json.dump(config, f, indent=2, ensure_ascii=False)
            return True
        except IOError:
            return False
    
    def update_config(self, updates: Dict) -> bool:
        """Update specific config keys."""
        config = self.get_config()
        config.update(updates)
        return self.save_config(config)


# Global instance
storage = ConfigStorage()