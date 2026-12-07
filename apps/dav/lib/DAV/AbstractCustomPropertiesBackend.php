<?php
/**
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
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
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-02-26.
 * Changes:
 *   - doctrine/dbal:3 (#41450)
 */

namespace OCA\DAV\DAV;

use OCP\Files\IRootFolder;
use OCP\IDBConnection;
use OCP\IUser;
use Sabre\DAV\Exception\Forbidden;
use Sabre\DAV\Exception\NotFound;
use Sabre\DAV\Exception\ServiceUnavailable;
use Sabre\DAV\INode;
use Sabre\DAV\PropertyStorage\Backend\BackendInterface;
use Sabre\DAV\PropFind;
use Sabre\DAV\PropPatch;
use Sabre\DAV\Tree;
use Sabre\DAV\Xml\Property\Complex;

abstract class AbstractCustomPropertiesBackend implements BackendInterface {
	/**
	 * Value is stored as string.
	 */
	public const VT_STRING = 1;

	/**
	 * Value is stored as XML fragment.
	 */
	public const VT_XML = 2;

	/**
	 * Value is stored as a property object.
	 */
	public const VT_OBJECT = 3;

	/**
	 * Ignored properties
	 *
	 * @var array
	 */
	protected $ignoredProperties = [
		'{DAV:}getcontentlength',
		'{DAV:}getcontenttype',
		'{DAV:}getetag',
		'{DAV:}quota-used-bytes',
		'{DAV:}quota-available-bytes',
		'{http://owncloud.org/ns}permissions',
		'{http://owncloud.org/ns}downloadURL',
		'{http://owncloud.org/ns}dDC',
		'{http://owncloud.org/ns}size',
	];

	/**
	 * @var Tree
	 */
	protected $tree;

	/**
	 * @var IDBConnection
	 */
	protected $connection;

	/**
	 * @var string
	 */
	protected $user;

	/**
	 * @var IRootFolder
	 */
	protected $rootFolder;

	/**
	 * Property cache for the filesystem items
	 * @var array
	 */
	protected $cache;

	/**
	 * @param Tree $tree node tree
	 * @param IDBConnection $connection database connection
	 * @param IUser $user owner of the tree and properties
	 */
	public function __construct(
		Tree $tree,
		IDBConnection $connection,
		IUser $user,
		IRootFolder $rootFolder
	) {
		$this->tree = $tree;
		$this->connection = $connection;
		$this->user = $user->getUID();
		$this->rootFolder = $rootFolder;
	}

	/**
	 * Returns a list of properties for these nodes
	 *
	 * @param string $path path
	 * @param INode $node
	 * @param array $requestedProperties requested properties or empty array for "all"
	 * @return array
	 * @note The properties list is a list of propertynames the client
	 * requested, encoded as xmlnamespace#tagName, for example:
	 * http://www.example.org/namespace#author If the array is empty, all
	 * properties should be returned
	 */
	abstract protected function getProperties($path, INode $node, array $requestedProperties);

	/**
	 * Update properties
	 *
	 * @param string $path
	 * @param INode $node node for which to update properties
	 * @param array $changedProperties array of properties to update
	 * @return bool
	 */
	abstract protected function updateProperties($path, INode $node, $changedProperties);

	/**
	 * Bulk load properties for children
	 *
	 * @param INode $node
	 * @param array $requestedProperties requested properties
	 *
	 * @return void
	 */
	abstract protected function loadChildrenProperties(INode $node, $requestedProperties);

	/**
	 * This method is called after a node is deleted.
	 *
	 * @param string $path path of node for which to delete properties
	 */
	abstract public function delete($path);

	/**
	 * @param string|int $key
	 * @return array|null
	 */
	protected function offsetGet($key) {
		if (!isset($this->cache[$key])) {
			return null;
		}
		return $this->cache[$key];
	}

	/**
	 * @param string|int $key
	 * @param array $value
	 */
	protected function offsetSet($key, $value) {
		$this->cache[$key] = $value;
	}

	/**
	 * @param string|int $key
	 */
	protected function offsetUnset($key) {
		unset($this->cache[$key]);
	}

	/**
	 * Fetches properties for a path.
	 *
	 * @param string $path
	 * @param PropFind $propFind
	 * @return void
	 */
	public function propFind($path, PropFind $propFind) {
		$node = $this->getNodeForPath($path);
		if ($node === null) {
			return;
		}

		$requestedProps = $propFind->get404Properties();

		// these might appear
		$requestedProps = \array_diff(
			$requestedProps,
			$this->ignoredProperties
		);

		if (empty($requestedProps)) {
			return;
		}

		if ($propFind->getDepth() !== 0) {
			$this->loadChildrenProperties($node, $requestedProps);
		}

		$props = $this->getProperties($path, $node, $requestedProps);
		foreach ($props as $propName => $propValue) {
			$propFind->set($propName, $propValue);
		}
	}

	/**
	 * Updates properties for a path
	 *
	 * @param string $path
	 * @param PropPatch $propPatch
	 *
	 * @return void
	 */
	public function propPatch($path, PropPatch $propPatch) {
		$node = $this->getNodeForPath($path);
		if ($node === null) {
			return;
		}

		$propPatch->handleRemaining(function ($changedProps) use ($path, $node) {
			return $this->updateProperties($path, $node, $changedProps);
		});
	}

	/**
	 * @param string $sql
	 * @param array $whereValues
	 * @param array $whereTypes
	 * @return array
	 */
	protected function fetchProperties($sql, $whereValues, $whereTypes) {
		$result = $this->connection->executeQuery(
			$sql,
			$whereValues,
			$whereTypes
		);

		$props = [];
		while ($row = $result->fetchAssociative()) {
			$props[$row['propertyname']] = $this->decodeValue($row['propertyvalue'], (int) $row['propertytype']);
		}

		$result->free();
		return $props;
	}

	/**
	 * @param string $path
	 * @return INode|null
	 */
	protected function getNodeForPath($path) {
		try {
			$node = $this->tree->getNodeForPath($path);
			return $node;
		} catch (ServiceUnavailable $e) {
			// might happen for unavailable mount points, skip
		} catch (Forbidden $e) {
			// might happen for excluded mount points, skip
		} catch (NotFound $e) {
			// in some rare (buggy) cases the node might not be found,
			// we catch the exception to prevent breaking the whole list with a 404
			// (soft fail)
			\OC::$server->getLogger()->warning(
				'Could not get node for path: "{path}" : {message}',
				[
					'app' => 'dav',
					'path' => $path,
					'message' => $e->getMessage(),
				]
			);
		}
		return null;
	}

	/**
	 * @param mixed|Complex $value
	 * @return array
	 */
	protected function encodeValue($value) {
		if (\is_scalar($value)) {
			$valueType = self::VT_STRING;
		} elseif ($value instanceof Complex) {
			$valueType = self::VT_XML;
			$value = $value->getXml();
		} else {
			$valueType = self::VT_OBJECT;
			$value = \serialize($value);
		}
		return [
			'value' => $value,
			'type' => $valueType
		];
	}

	/**
	 * @param string $value
	 * @param int $valueType
	 * @return mixed|Complex
	 */
	protected function decodeValue($value, $valueType) {
		if ($valueType === self::VT_STRING) {
			return $value;
		} elseif ($valueType === self::VT_XML) {
			return new Complex($value);
		} elseif ($valueType === self::VT_OBJECT) {
			return $this->unserializePropertyValue($value);
		}
	}

	/**
	 * Entserialisiert einen gespeicherten Eigenschaftswert mit Klassenschranke.
	 *
	 * Bisher stand hier ein nacktes unserialize(). Der Wert kommt zwar aus der
	 * eigenen Datenbank und wird von encodeValue() geschrieben - ein offener
	 * Angriffsweg ist das also nicht -, aber ein nacktes unserialize() ist die
	 * denkbar weiteste Schranke: JEDE geladene Klasse darf entstehen, samt
	 * __wakeup() und __destruct(). Wer irgendwann Schreibzugriff auf die
	 * Tabelle bekommt, haette daraus eine Gadget-Kette bauen koennen.
	 *
	 * Zwei Durchgaenge, wie in OC\Command\CommandJob:
	 *  1. ohne Objekte, nur um die enthaltenen Klassennamen abzulesen;
	 *  2. mit genau diesen Namen - und nur, wenn sie aus einem der Bereiche
	 *     stammen, die hier ueberhaupt Eigenschaftswerte ablegen. Damit sind
	 *     die Klassen der mitgelieferten Fremdbibliotheken ausgeschlossen,
	 *     und genau aus denen bestehen die bekannten Gadget-Ketten.
	 *
	 * @param string $value
	 * @return mixed null, wenn der Wert nicht sicher gelesen werden kann
	 */
	private function unserializePropertyValue($value) {
		$erlaubteBereiche = ['Sabre\\', 'OC\\', 'OCA\\', 'OCP\\', 'OCO\\'];

		$ohneObjekte = \unserialize($value, ['allowed_classes' => false]);
		if ($ohneObjekte === false && $value !== \serialize(false)) {
			return null;
		}

		$klassen = [];
		$this->collectClassNames($ohneObjekte, $klassen);
		if ($klassen === []) {
			// Nur Zeichenketten, Zahlen und Arrays - der zweite Durchgang
			// braeuchte gar nichts anderes zu tun.
			return $ohneObjekte;
		}

		foreach ($klassen as $klasse) {
			$erlaubt = false;
			foreach ($erlaubteBereiche as $bereich) {
				if (\strpos($klasse, $bereich) === 0) {
					$erlaubt = true;
					break;
				}
			}
			if (!$erlaubt) {
				\OC::$server->getLogger()->warning(
					'refusing to unserialize custom property value containing class {class}',
					['app' => 'dav', 'class' => $klasse]
				);
				return null;
			}
		}

		return \unserialize($value, ['allowed_classes' => $klassen]);
	}

	/**
	 * Sammelt rekursiv die Klassennamen aus einem Wert, der mit
	 * allowed_classes => false gelesen wurde. Objekte liegen dort als
	 * __PHP_Incomplete_Class vor und tragen ihren Namen als Eigenschaft.
	 *
	 * @param mixed $wert
	 * @param array $namen
	 * @param int $tiefe Rekursionsbremse gegen tief verschachtelte Nutzlasten
	 * @return void
	 */
	private function collectClassNames($wert, array &$namen, $tiefe = 0) {
		if ($tiefe > 32) {
			// Zu tief: als "nicht sicher lesbar" behandeln, indem ein Name
			// eingetragen wird, den keine Positivliste kennt.
			$namen[] = '__zu_tief__';
			return;
		}
		if ($wert instanceof \__PHP_Incomplete_Class) {
			$felder = (array)$wert;
			$name = $felder['__PHP_Incomplete_Class_Name'] ?? null;
			if (\is_string($name) && $name !== '' && !\in_array($name, $namen, true)) {
				$namen[] = $name;
			}
			unset($felder['__PHP_Incomplete_Class_Name']);
			foreach ($felder as $feld) {
				$this->collectClassNames($feld, $namen, $tiefe + 1);
			}
			return;
		}
		if (\is_array($wert)) {
			foreach ($wert as $feld) {
				$this->collectClassNames($feld, $namen, $tiefe + 1);
			}
		}
	}
}
