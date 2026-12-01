<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */

namespace OCA\DAV\Command;

use OC\Repair\RemoveOrphanedDavProperties;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;

/**
 * Entfernt Eigenschaften gelöschter Kalender, Adressbücher, Termine und Kontakte
 * auf Abruf. Dieselbe Bereinigung läuft einmal von selbst als Reparaturschritt
 * beim Update; mit --dry-run lässt sich vorher zählen, was sie entfernt.
 */
class CleanupOrphanedProperties extends Command {
	/** @var RemoveOrphanedDavProperties */
	private $cleaner;

	/**
	 * @param RemoveOrphanedDavProperties $cleaner
	 */
	public function __construct(RemoveOrphanedDavProperties $cleaner) {
		parent::__construct();
		$this->cleaner = $cleaner;
	}

	protected function configure() {
		$this
			->setName('dav:cleanup-orphaned-properties')
			->setDescription('Remove properties of deleted calendars, address books, events and contacts')
			->addOption(
				'dry-run',
				null,
				InputOption::VALUE_NONE,
				'Only count the properties that would be removed'
			);
	}

	protected function execute(InputInterface $input, OutputInterface $output): int {
		if ($input->getOption('dry-run')) {
			$count = $this->cleaner->removeOrphans(true);
			$output->writeln("$count properties of deleted calendars, address books, events and contacts would be removed.");
			return 0;
		}

		$count = $this->cleaner->removeOrphans(false);
		$output->writeln("Removed $count properties of deleted calendars, address books, events and contacts.");
		return 0;
	}
}
